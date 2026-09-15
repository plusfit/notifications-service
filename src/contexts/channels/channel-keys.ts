/**
 * Channel identity, owned by the channels context.
 *
 * DTOs, schemas and the dispatcher all need to agree on what a channel is
 * called, so the list lives here rather than in any one of them.
 */
export const NOTIFICATION_CHANNELS = ['whatsapp', 'push'] as const;

export type NotificationChannelKey = (typeof NOTIFICATION_CHANNELS)[number];
