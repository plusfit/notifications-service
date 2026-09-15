import { Injectable, Inject, Logger, BadRequestException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Agenda } from 'agenda';
import { ConfigService } from '@nestjs/config';
import { Batch, BatchDocument, BatchStatus } from './batch.schema';
import { Job, JobDocument, JobStatus } from './job.schema';
import { CsvRow } from './csv-parser.service';
import { EnvVars } from '../../config/env.validation';
import { NotificationChannelKey } from '../channels/channel-keys';
import { queueFor } from './queue-names';

/** One bulk row: an address and the message that ships to it. */
export interface BulkRecipient {
  /** E.164 phone for whatsapp, device token for push. */
  to: string;
  message: string;
  /** Heading. Required by push, ignored by whatsapp. */
  title?: string;
  data?: Record<string, string>;
}

@Injectable()
export class BulkService {
  private readonly logger = new Logger(BulkService.name);

  constructor(
    @InjectModel(Batch.name) private batchModel: Model<BatchDocument>,
    @InjectModel(Job.name) private jobModel: Model<JobDocument>,
    @Inject('AGENDA') private agenda: Agenda,
    private configService: ConfigService<EnvVars, true>,
  ) {}

  async enqueue(fileName: string, rows: CsvRow[], apiKeyName: string, correlationId?: string) {
    const batch = await this.batchModel.create({
      fileName,
      totalRows: rows.length,
      apiKeyName,
      correlationId,
      status: BatchStatus.PROCESSING,
    });

    const delayMin = this.configService.get('DELAY_MIN_MS', { infer: true });
    const delayMax = this.configService.get('DELAY_MAX_MS', { infer: true });

    let cumulativeDelay = 0;
    const jobs: JobDocument[] = [];

    for (const row of rows) {
      // Random delay between rows (cumulative)
      const randomDelay = Math.floor(Math.random() * (delayMax - delayMin + 1)) + delayMin;
      cumulativeDelay += randomDelay;
      
      const scheduledFor = new Date(Date.now() + cumulativeDelay);

      this.logger.log(`Scheduling notification to ${row.to} for ${scheduledFor.toISOString()} (delay: ${randomDelay}ms, total offset: ${cumulativeDelay}ms)`);

      const job = await this.jobModel.create({
        batchId: batch._id as Types.ObjectId,
        to: row.to,
        message: row.message,
        channel: 'whatsapp', // Default for now
        status: JobStatus.QUEUED,
        scheduledFor,
      });

      // Schedule in Agenda
      await this.agenda.schedule(scheduledFor, 'notifications.dispatch', { 
        jobId: job._id.toString() 
      });

      jobs.push(job);
    }

    return {
      batchId: batch._id,
      total: rows.length,
    };
  }

  /**
   * File-less bulk send: same Batch/Job/Agenda pipeline as the CSV path, fed
   * with one row per recipient. Each row carries its own message so the gym
   * backend can interpolate {nombre} per client; the shared-message shape
   * arrives already expanded by the controller. Jobs are bulk-inserted instead
   * of created one await at a time — the serial insert is what forced the CSV
   * flow to cap files at 45 recipients to stay inside the proxy timeout.
   */
  async enqueueDirect(
    recipients: BulkRecipient[],
    apiKeyName: string,
    correlationId?: string,
    channel: NotificationChannelKey = 'whatsapp',
  ) {
    // First occurrence wins: an address shared by two clients gets one message.
    const uniqueByRecipient = new Map<string, BulkRecipient>();
    for (const recipient of recipients) {
      if (!uniqueByRecipient.has(recipient.to)) {
        uniqueByRecipient.set(recipient.to, recipient);
      }
    }

    const maxRows = this.configService.get('BULK_MAX_ROWS', { infer: true });
    if (uniqueByRecipient.size > maxRows) {
      throw new BadRequestException(`Recipient list exceeds maximum of ${maxRows} rows`);
    }

    const batch = await this.batchModel.create({
      fileName: 'direct-send',
      totalRows: uniqueByRecipient.size,
      apiKeyName,
      correlationId,
      status: BatchStatus.PROCESSING,
    });

    const now = Date.now();
    let cumulativeDelay = 0;

    const jobDocs = [...uniqueByRecipient.values()].map((recipient) => {
      cumulativeDelay += this.spacingFor(channel);
      return {
        batchId: batch._id as Types.ObjectId,
        to: recipient.to,
        message: recipient.message,
        title: recipient.title,
        data: recipient.data,
        channel,
        status: JobStatus.QUEUED,
        scheduledFor: new Date(now + cumulativeDelay),
      };
    });

    const jobs = await this.jobModel.insertMany(jobDocs);
    const queue = queueFor(channel);

    await Promise.all(
      jobs.map((job) =>
        this.agenda.schedule(job.scheduledFor, queue, {
          jobId: job._id.toString(),
        }),
      ),
    );

    this.logger.log(
      `Direct batch ${batch._id} enqueued on ${queue}: ${uniqueByRecipient.size} recipients over ${cumulativeDelay}ms`,
    );

    return {
      batchId: batch._id,
      total: uniqueByRecipient.size,
    };
  }

  /**
   * Anti-burst spacing between rows.
   *
   * It exists to stop WhatsApp from banning the number for blasting. Push has
   * no such provider limit, so spacing it would only delay reminders that are
   * time-sensitive by nature.
   */
  private spacingFor(channel: NotificationChannelKey): number {
    if (channel === 'push') return 0;

    const delayMin = this.configService.get('DELAY_MIN_MS', { infer: true });
    const delayMax = this.configService.get('DELAY_MAX_MS', { infer: true });

    return Math.floor(Math.random() * (delayMax - delayMin + 1)) + delayMin;
  }

  /**
   * Batch status plus the per-recipient failure codes.
   *
   * The counters alone cannot tell the caller WHICH device tokens are dead, and
   * that is precisely what the gym backend needs in order to prune them.
   */
  async getBatch(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;

    const batch = await this.batchModel.findById(id).exec();
    if (!batch) return null;

    const failed = await this.jobModel
      .find({ batchId: batch._id, status: JobStatus.FAILED })
      .select('to failureCode')
      .lean()
      .exec();

    return {
      ...batch.toObject(),
      failures: failed.map((job) => ({
        to: job.to,
        failureCode: job.failureCode,
      })),
    };
  }

  async getJob(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.jobModel.findById(id).exec();
  }
}
