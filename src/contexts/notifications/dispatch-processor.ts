import { Injectable, Inject, OnModuleInit, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Agenda, Job as AgendaJob } from 'agenda';
import { NotificationsService } from './notifications.service';
import { Job, JobDocument, JobStatus } from './job.schema';
import { Batch, BatchDocument, BatchStatus } from './batch.schema';
import { NOTIFICATION_CHANNELS } from '../channels/channel-keys';
import { QUEUE_CONCURRENCY, queueFor } from './queue-names';
import { ChannelFailureCode } from '../channels/channel-send-error';

interface DispatchJobData {
  jobId: string;
  /** Attempts at LOADING the job document. */
  attempt?: number;
  /** Attempts at SENDING after a transient provider failure. */
  sendAttempt?: number;
}

/** Shape of a classified channel failure, as it crosses the service boundary. */
interface ClassifiedFailure {
  failureCode: ChannelFailureCode;
  permanent: boolean;
}

const isClassifiedFailure = (error: unknown): error is Error & ClassifiedFailure =>
  typeof (error as ClassifiedFailure)?.failureCode === 'string' &&
  typeof (error as ClassifiedFailure)?.permanent === 'boolean';

@Injectable()
export class DispatchProcessor implements OnModuleInit {
  private readonly logger = new Logger(DispatchProcessor.name);

  private static readonly MAX_LOAD_ATTEMPTS = 3;
  private static readonly MAX_SEND_ATTEMPTS = 3;
  private static readonly RETRY_BACKOFF_MS = 60000;

  constructor(
    @Inject('AGENDA') private agenda: Agenda,
    @InjectModel(Job.name) private jobModel: Model<JobDocument>,
    @InjectModel(Batch.name) private batchModel: Model<BatchDocument>,
    private notificationsService: NotificationsService,
  ) {}

  onModuleInit() {
    // One queue per channel: concurrency 1 exists only to protect the single
    // WhatsApp session, and holding push behind it would serialize reminders
    // that have no provider limit at all.
    for (const channel of NOTIFICATION_CHANNELS) {
      this.agenda.define(
        queueFor(channel),
        async (agendaJob: AgendaJob) => {
          const data = agendaJob.attrs.data as DispatchJobData;
          if (data?.jobId) {
            await this.processJob(data.jobId, data.attempt ?? 0, data.sendAttempt ?? 0);
          }
        },
        { concurrency: QUEUE_CONCURRENCY[channel] },
      );
    }

    // Agenda stores failReason in Mongo but says nothing otherwise, so a job
    // that dies before touching its Job document used to fail in total silence.
    this.agenda.on('fail', (error: Error, agendaJob: AgendaJob) => {
      this.logger.error(
        `Agenda job "${agendaJob.attrs.name}" failed (data: ${JSON.stringify(agendaJob.attrs.data)}): ${error?.message}`,
      );
    });

    this.agenda.start().then(() => this.logger.log('Agenda processor started'));
  }

  private async processJob(jobId: string, attempt: number, sendAttempt = 0) {
    let job: JobDocument | null;

    try {
      job = await this.jobModel.findById(jobId);
    } catch (error: any) {
      // The Job document is unreachable, so it stays QUEUED and its Batch stays
      // PROCESSING. Agenda leaves nextRunAt null on failure, so without an
      // explicit reschedule the batch would sit unfinished forever.
      await this.scheduleRetry(jobId, attempt, error);
      throw error;
    }

    if (!job || job.status !== JobStatus.QUEUED) return;

    this.logger.log(`Processing job ${jobId} for ${job.to}. (Scheduled for: ${job.scheduledFor.toISOString()})`);

    try {
      // Use NotificationsService to leverage daily cap and audit log logic
      const result = await this.notificationsService.dispatch({
        channel: job.channel,
        to: job.to,
        message: job.message,
        title: job.title,
        data: job.data,
      });

      job.status = JobStatus.DISPATCHED;
      job.providerMessageId = result.providerMessageId;
      job.processedAt = new Date();
      await job.save();

      if (job.batchId) {
        await this.updateBatchProgress(job.batchId, 'success');
      }
    } catch (error: any) {
      if (error?.status === 429) {
        // Daily cap hit, cancel this and potentially other pending jobs in this batch
        job.status = JobStatus.CANCELLED_DAILY_CAP;
        job.error = 'Daily cap reached';
        await job.save();
        
        if (job.batchId) {
          await this.cancelRemainingBatchJobs(job.batchId);
        }
      } else if (
        isClassifiedFailure(error) &&
        !error.permanent &&
        sendAttempt < DispatchProcessor.MAX_SEND_ATTEMPTS
      ) {
        // The provider was momentarily unable to accept the message. Leave the
        // job QUEUED and do not advance the batch, so the retry can complete it.
        await this.scheduleSendRetry(job, sendAttempt, error);
      } else {
        job.status = JobStatus.FAILED;
        job.error = error?.message || 'Unknown error';
        if (isClassifiedFailure(error)) {
          job.failureCode = error.failureCode;
        }
        await job.save();

        if (job.batchId) {
          await this.updateBatchProgress(job.batchId, 'failure');
        }
      }
    }
  }

  /** Re-queues a job on its own channel queue after a transient failure. */
  private async scheduleSendRetry(
    job: JobDocument,
    sendAttempt: number,
    error: Error & ClassifiedFailure,
  ) {
    const nextAttempt = sendAttempt + 1;
    const runAt = new Date(Date.now() + nextAttempt * DispatchProcessor.RETRY_BACKOFF_MS);

    this.logger.warn(
      `Transient failure sending job ${job._id} (${error.message}). Retry ${nextAttempt} at ${runAt.toISOString()}`,
    );

    await this.agenda.schedule(runAt, queueFor(job.channel), {
      jobId: job._id.toString(),
      sendAttempt: nextAttempt,
    });
  }

  private async scheduleRetry(jobId: string, attempt: number, error: Error) {
    if (attempt >= DispatchProcessor.MAX_LOAD_ATTEMPTS) {
      this.logger.error(
        `Giving up on job ${jobId} after ${attempt} load attempts: ${error?.message}`,
      );
      return;
    }

    const nextAttempt = attempt + 1;
    const runAt = new Date(Date.now() + nextAttempt * DispatchProcessor.RETRY_BACKOFF_MS);

    this.logger.warn(
      `Could not load job ${jobId} (${error?.message}). Retry ${nextAttempt} at ${runAt.toISOString()}`,
    );

    // The channel is unknown here: the job document is exactly what could not
    // be read. The whatsapp queue is the safe default, since only a job that
    // loads can tell us it belongs on another one.
    await this.agenda.schedule(runAt, queueFor('whatsapp'), {
      jobId,
      attempt: nextAttempt,
    });
  }

  private async updateBatchProgress(batchId: Types.ObjectId | undefined, result: 'success' | 'failure') {
    if (!batchId) return;
    const update: any = { $inc: { processedRows: 1 } };
    if (result === 'success') {
      update.$inc.successCount = 1;
    } else {
      update.$inc.failureCount = 1;
    }

    const batch = await this.batchModel.findByIdAndUpdate(batchId, update, { returnDocument: 'after' });
    
    if (batch && batch.processedRows >= batch.totalRows) {
      batch.status = BatchStatus.COMPLETED;
      await batch.save();
    }
  }

  private async cancelRemainingBatchJobs(batchId: Types.ObjectId | undefined) {
    if (!batchId) return;
    await this.jobModel.updateMany(
      { batchId, status: JobStatus.QUEUED },
      { status: JobStatus.CANCELLED_DAILY_CAP, error: 'Daily cap reached' }
    );
    
    await this.batchModel.findByIdAndUpdate(batchId, { 
      status: BatchStatus.FAILED,
      // We could also calculate how many were cancelled
    });
  }
}
