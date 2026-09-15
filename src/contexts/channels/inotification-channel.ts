export interface NotificationResult {
  providerMessageId?: string;
  sentAt: Date;
  metadata?: Record<string, any>;
}

/**
 * Channel-agnostic content of a notification.
 *
 * Every channel reads the fields it can render and ignores the rest, so the
 * dispatch path stays generic. Per-channel requirements (for example, push
 * needing a title) are enforced at the DTO layer, where the channel is known.
 */
export interface NotificationPayload {
  /** Main text of the notification. Required by every channel. */
  body: string;

  /** Short heading. Rendered by channels that support one; ignored by WhatsApp. */
  title?: string;

  /** Extra key-value data carried to the recipient device, e.g. a deep-link url. */
  data?: Record<string, string>;
}

export interface INotificationChannel {
  /** Unique key for the channel (e.g., 'whatsapp', 'email') */
  readonly key: string;

  /** Send a single notification */
  send(to: string, payload: NotificationPayload): Promise<NotificationResult>;

  /** Check if the channel is healthy (e.g., circuit breaker status, connection) */
  healthy(): boolean;
}

export const CHANNEL_TOKEN = Symbol('CHANNEL_TOKEN');
