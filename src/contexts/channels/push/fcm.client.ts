import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { initializeApp, cert } from 'firebase-admin/app';
import { getMessaging, type Message, type Messaging } from 'firebase-admin/messaging';
import { EnvVars, FirebaseServiceAccount } from '../../../config/env.validation';

/**
 * Named app so this client never collides with a default Firebase app that
 * another part of the process might initialize.
 */
export const FCM_APP_NAME = 'notifications-push';

/**
 * Thin wrapper around firebase-admin.
 *
 * It owns the whole firebase surface: credential handling and the single app
 * instance. It deliberately does NOT interpret provider errors — classifying
 * them into permanent and transient failures belongs to the push channel.
 */
@Injectable()
export class FcmClient {
  private readonly logger = new Logger(FcmClient.name);
  private readonly credential?: FirebaseServiceAccount;
  private messaging: Messaging | null = null;

  constructor(configService: ConfigService<EnvVars, true>) {
    this.credential = configService.get('FIREBASE_SERVICE_ACCOUNT', { infer: true });

    if (!this.credential) {
      this.logger.warn(
        'FIREBASE_SERVICE_ACCOUNT is not set: the push channel will not be available',
      );
    }
  }

  /** Whether credentials are present. Used to decide if the push channel registers. */
  isConfigured(): boolean {
    return this.credential !== undefined;
  }

  /** Send one message. Provider errors bubble up untouched. */
  async send(message: Message): Promise<string> {
    return this.getMessaging().send(message);
  }

  /** Initializes the Firebase app on first use and reuses it afterwards. */
  private getMessaging(): Messaging {
    if (this.messaging) {
      return this.messaging;
    }

    if (!this.credential) {
      throw new Error('FCM is not configured: FIREBASE_SERVICE_ACCOUNT is missing');
    }

    const app = initializeApp({ credential: cert(this.credential) }, FCM_APP_NAME);
    this.messaging = getMessaging(app);

    this.logger.log(`FCM client initialized for project ${this.credential.projectId}`);

    return this.messaging;
  }
}
