import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { Message } from 'firebase-admin/messaging';
import { FcmClient } from './fcm.client';
import { EnvVars, FirebaseServiceAccount } from '../../../config/env.validation';

const initializeApp = vi.hoisted(() => vi.fn(() => ({ name: 'notifications-push' })));
const cert = vi.hoisted(() => vi.fn((c: unknown) => ({ _cert: c })));
const send = vi.hoisted(() => vi.fn());
const getMessaging = vi.hoisted(() => vi.fn(() => ({ send })));

vi.mock('firebase-admin/app', () => ({ initializeApp, cert }));
vi.mock('firebase-admin/messaging', () => ({ getMessaging }));

const credential: FirebaseServiceAccount = {
  projectId: 'project-gym-e5005',
  clientEmail: 'firebase-adminsdk@project-gym-e5005.iam.gserviceaccount.com',
  privateKey: '-----BEGIN PRIVATE KEY-----\nMIIfake\n-----END PRIVATE KEY-----\n',
};

const buildConfig = (value: FirebaseServiceAccount | undefined) =>
  ({
    get: vi.fn().mockImplementation((key: string) =>
      key === 'FIREBASE_SERVICE_ACCOUNT' ? value : null,
    ),
  }) as unknown as ConfigService<EnvVars, true>;

const message: Message = {
  token: 'device-token-abc',
  notification: { title: 'Hoy toca pierna', body: 'Tu rutina te espera' },
};

describe('FcmClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    send.mockResolvedValue('projects/project-gym-e5005/messages/1234');
  });

  describe('when no service account is configured', () => {
    it('reports itself as not configured', () => {
      expect(new FcmClient(buildConfig(undefined)).isConfigured()).toBe(false);
    });

    it('fails on send without touching firebase', async () => {
      const client = new FcmClient(buildConfig(undefined));

      await expect(client.send(message)).rejects.toThrow(
        'FCM is not configured: FIREBASE_SERVICE_ACCOUNT is missing',
      );
      expect(initializeApp).not.toHaveBeenCalled();
    });
  });

  describe('when a service account is configured', () => {
    it('reports itself as configured', () => {
      expect(new FcmClient(buildConfig(credential)).isConfigured()).toBe(true);
    });

    it('does not initialize firebase until the first send', () => {
      new FcmClient(buildConfig(credential));

      expect(initializeApp).not.toHaveBeenCalled();
    });

    it('initializes a named app with the decoded credential on first send', async () => {
      const client = new FcmClient(buildConfig(credential));

      await client.send(message);

      expect(cert).toHaveBeenCalledWith(credential);
      expect(initializeApp).toHaveBeenCalledWith(
        { credential: { _cert: credential } },
        'notifications-push',
      );
    });

    it('reuses the same app across sends', async () => {
      const client = new FcmClient(buildConfig(credential));

      await client.send(message);
      await client.send(message);

      expect(initializeApp).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledTimes(2);
    });

    it('returns the provider message id', async () => {
      const client = new FcmClient(buildConfig(credential));

      await expect(client.send(message)).resolves.toBe(
        'projects/project-gym-e5005/messages/1234',
      );
      expect(send).toHaveBeenCalledWith(message);
    });

    it('propagates provider errors untouched so the channel can classify them', async () => {
      const providerError = Object.assign(new Error('Requested entity was not found.'), {
        code: 'messaging/registration-token-not-registered',
      });
      send.mockRejectedValueOnce(providerError);

      const client = new FcmClient(buildConfig(credential));

      await expect(client.send(message)).rejects.toBe(providerError);
    });
  });
});
