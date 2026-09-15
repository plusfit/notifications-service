import { NotificationChannelKey } from '../channels/channel-keys';

/**
 * One Agenda queue per channel.
 *
 * They are separate because their constraints are opposite: WhatsApp runs a
 * single session and must trickle messages out serially, while push can fan out
 * in parallel with no provider-imposed spacing.
 */
export const DISPATCH_QUEUES = {
  whatsapp: 'notifications.dispatch',
  push: 'notifications.dispatch.push',
} as const satisfies Record<NotificationChannelKey, string>;

export type DispatchQueueName = (typeof DISPATCH_QUEUES)[NotificationChannelKey];

/** Concurrency per queue: 1 protects the single WhatsApp session. */
export const QUEUE_CONCURRENCY: Record<NotificationChannelKey, number> = {
  whatsapp: 1,
  push: 10,
};

export const queueFor = (channel: NotificationChannelKey): DispatchQueueName =>
  DISPATCH_QUEUES[channel];
