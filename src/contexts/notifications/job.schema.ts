import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';
import {
  NOTIFICATION_CHANNELS,
  NotificationChannelKey,
} from '../channels/channel-keys';
import { ChannelFailureCode } from '../channels/channel-send-error';

export type JobDocument = Job & Document;

export enum JobStatus {
  PENDING = 'pending',
  QUEUED = 'queued',
  DISPATCHED = 'dispatched',
  FAILED = 'failed',
  CANCELLED_DAILY_CAP = 'cancelled_daily_cap',
}

@Schema({ timestamps: true })
export class Job {
  @Prop({ type: Types.ObjectId, ref: 'Batch', required: false })
  batchId?: Types.ObjectId;

  @Prop({ required: true })
  to!: string;

  @Prop({ required: true })
  message!: string;

  /** Heading. Only channels that render one (push) use it. */
  @Prop()
  title?: string;

  /** Flat string map delivered with the notification, e.g. a deep link. */
  @Prop({ type: Object })
  data?: Record<string, string>;

  @Prop({ required: true, type: String, enum: NOTIFICATION_CHANNELS })
  channel!: NotificationChannelKey;

  @Prop({ type: String, enum: JobStatus, default: JobStatus.PENDING })
  status!: JobStatus;

  @Prop()
  scheduledFor!: Date;

  @Prop()
  processedAt?: Date;

  @Prop()
  providerMessageId?: string;

  @Prop()
  error?: string;

  /**
   * Why the send failed, when the channel could tell. The gym backend reads
   * UNREGISTERED from the batch response to prune dead device tokens.
   */
  @Prop({ type: String })
  failureCode?: ChannelFailureCode;
}

export const JobSchema = SchemaFactory.createForClass(Job);

JobSchema.index({ batchId: 1 });
JobSchema.index({ status: 1 });
JobSchema.index({ scheduledFor: 1 });
