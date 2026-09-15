import { Injectable, Logger } from '@nestjs/common';
import type { Message } from 'firebase-admin/messaging';
import {
  INotificationChannel,
  NotificationPayload,
  NotificationResult,
} from '../inotification-channel';
import { ChannelFailureCode, ChannelSendError } from '../channel-send-error';
import { FcmClient } from './fcm.client';

/**
 * Maps a firebase-admin messaging error code to how the dispatcher should react.
 *
 * Anything absent from this table is treated as transient on purpose: retrying a
 * permanent failure costs three attempts, while dropping a transient one loses
 * the notification outright.
 */
const FAILURE_BY_PROVIDER_CODE: Record<string, ChannelFailureCode> = {
  'messaging/registration-token-not-registered': 'UNREGISTERED',
  'messaging/invalid-registration-token': 'INVALID_ARGUMENT',
  'messaging/invalid-argument': 'INVALID_ARGUMENT',
  'messaging/invalid-recipient': 'INVALID_ARGUMENT',
  'messaging/mismatched-credential': 'INVALID_ARGUMENT',
  'messaging/third-party-auth-error': 'INVALID_ARGUMENT',
  'messaging/server-unavailable': 'TRANSIENT',
  'messaging/unavailable': 'TRANSIENT',
  'messaging/internal-error': 'TRANSIENT',
  'messaging/unknown-error': 'TRANSIENT',
  'messaging/quota-exceeded': 'TRANSIENT',
  'messaging/message-rate-exceeded': 'TRANSIENT',
  'messaging/device-message-rate-exceeded': 'TRANSIENT',
};

/** Failure codes the dispatcher must not retry. */
const PERMANENT: ReadonlySet<ChannelFailureCode> = new Set<ChannelFailureCode>([
  'UNREGISTERED',
  'INVALID_ARGUMENT',
]);

@Injectable()
export class PushChannel implements INotificationChannel {
  private readonly logger = new Logger(PushChannel.name);

  public readonly key = 'push';

  constructor(private readonly fcmClient: FcmClient) {}

  async send(to: string, payload: NotificationPayload): Promise<NotificationResult> {
    // Web Push always renders a heading. Catch it here rather than letting FCM
    // reject the message after a network round trip.
    if (!payload.title) {
      throw new ChannelSendError(
        'Push notifications require a title',
        'INVALID_ARGUMENT',
        true,
      );
    }

    try {
      const providerMessageId = await this.fcmClient.send(this.buildMessage(to, payload));

      return {
        providerMessageId,
        sentAt: new Date(),
        metadata: { channel: this.key },
      };
    } catch (error) {
      throw this.classify(error);
    }
  }

  /** Configuration check only: never opens a connection. */
  healthy(): boolean {
    return this.fcmClient.isConfigured();
  }

  private buildMessage(to: string, payload: NotificationPayload): Message {
    const link = payload.data?.url;

    return {
      token: to,
      notification: { title: payload.title, body: payload.body },
      ...(payload.data ? { data: payload.data } : {}),
      webpush: {
        notification: { title: payload.title, body: payload.body },
        ...(link ? { fcmOptions: { link } } : {}),
      },
    };
  }

  private classify(error: unknown): ChannelSendError {
    const code = (error as { code?: string })?.code;
    const message = (error as { message?: string })?.message ?? 'Unknown push failure';
    const failureCode = (code && FAILURE_BY_PROVIDER_CODE[code]) || 'TRANSIENT';
    const permanent = PERMANENT.has(failureCode);

    if (!code || !FAILURE_BY_PROVIDER_CODE[code]) {
      this.logger.warn(
        `Unrecognized push failure "${code ?? 'no code'}", retrying as transient: ${message}`,
      );
    }

    return new ChannelSendError(message, failureCode, permanent, error);
  }
}
