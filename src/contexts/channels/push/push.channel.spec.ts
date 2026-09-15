import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { TokenMessage } from 'firebase-admin/messaging';
import { PushChannel } from './push.channel';
import { FcmClient } from './fcm.client';
import { ChannelSendError } from '../channel-send-error';

const buildFcm = (configured = true) =>
  ({
    isConfigured: vi.fn().mockReturnValue(configured),
    send: vi.fn().mockResolvedValue('projects/project-gym-e5005/messages/99'),
  }) as unknown as FcmClient;

/** Builds an error shaped like the ones firebase-admin throws. */
const providerError = (code: string, message = 'provider failed') =>
  Object.assign(new Error(message), { code });

const TOKEN = 'device-token-abc';

describe('PushChannel', () => {
  let fcm: FcmClient;
  let channel: PushChannel;

  beforeEach(() => {
    fcm = buildFcm();
    channel = new PushChannel(fcm);
  });

  it('exposes the push key', () => {
    expect(channel.key).toBe('push');
  });

  describe('healthy', () => {
    it('is healthy when credentials are configured, without touching the network', () => {
      expect(channel.healthy()).toBe(true);
      expect(fcm.send).not.toHaveBeenCalled();
    });

    it('is unhealthy when credentials are missing', () => {
      expect(new PushChannel(buildFcm(false)).healthy()).toBe(false);
    });
  });

  describe('successful send', () => {
    it('maps the payload onto the FCM message', async () => {
      await channel.send(TOKEN, {
        title: 'Hoy toca pierna',
        body: 'Tu rutina te espera',
        data: { url: '/routine/today', ruleKey: 'routineDay' },
      });

      const sent = vi.mocked(fcm.send).mock.calls[0][0] as TokenMessage;

      expect(sent.token).toBe(TOKEN);
      expect(sent.notification).toEqual({
        title: 'Hoy toca pierna',
        body: 'Tu rutina te espera',
      });
      expect(sent.data).toEqual({ url: '/routine/today', ruleKey: 'routineDay' });
      expect(sent.webpush?.fcmOptions).toEqual({ link: '/routine/today' });
    });

    it('omits the deep link when the payload carries no url', async () => {
      await channel.send(TOKEN, { title: 'Hola', body: 'Sin link' });

      const sent = vi.mocked(fcm.send).mock.calls[0][0] as TokenMessage;

      expect(sent.webpush?.fcmOptions).toBeUndefined();
    });

    it('returns the provider message id and a send timestamp', async () => {
      const result = await channel.send(TOKEN, { title: 'Hola', body: 'Cuerpo' });

      expect(result.providerMessageId).toBe('projects/project-gym-e5005/messages/99');
      expect(result.sentAt).toBeInstanceOf(Date);
    });
  });

  describe('payload validation', () => {
    it('rejects a payload without a title as a permanent failure', async () => {
      const error = await channel.send(TOKEN, { body: 'Sin titulo' }).catch((e) => e);

      expect(error).toBeInstanceOf(ChannelSendError);
      expect(error.failureCode).toBe('INVALID_ARGUMENT');
      expect(error.permanent).toBe(true);
      expect(fcm.send).not.toHaveBeenCalled();
    });
  });

  describe('failure classification', () => {
    const permanent: [string, string][] = [
      ['messaging/registration-token-not-registered', 'UNREGISTERED'],
      ['messaging/invalid-registration-token', 'INVALID_ARGUMENT'],
      ['messaging/invalid-argument', 'INVALID_ARGUMENT'],
      ['messaging/mismatched-credential', 'INVALID_ARGUMENT'],
    ];

    it.each(permanent)('classifies %s as permanent %s', async (code, failureCode) => {
      vi.mocked(fcm.send).mockRejectedValueOnce(providerError(code));

      const error = await channel
        .send(TOKEN, { title: 'Hola', body: 'Cuerpo' })
        .catch((e) => e);

      expect(error).toBeInstanceOf(ChannelSendError);
      expect(error.failureCode).toBe(failureCode);
      expect(error.permanent).toBe(true);
    });

    const transient = [
      'messaging/server-unavailable',
      'messaging/unavailable',
      'messaging/internal-error',
      'messaging/quota-exceeded',
      'messaging/message-rate-exceeded',
    ];

    it.each(transient)('classifies %s as transient', async (code) => {
      vi.mocked(fcm.send).mockRejectedValueOnce(providerError(code));

      const error = await channel
        .send(TOKEN, { title: 'Hola', body: 'Cuerpo' })
        .catch((e) => e);

      expect(error.failureCode).toBe('TRANSIENT');
      expect(error.permanent).toBe(false);
    });

    it('treats an unknown provider code as transient so the job is retried', async () => {
      vi.mocked(fcm.send).mockRejectedValueOnce(providerError('messaging/brand-new-code'));

      const error = await channel
        .send(TOKEN, { title: 'Hola', body: 'Cuerpo' })
        .catch((e) => e);

      expect(error.failureCode).toBe('TRANSIENT');
      expect(error.permanent).toBe(false);
    });

    it('treats an error without a code as transient', async () => {
      vi.mocked(fcm.send).mockRejectedValueOnce(new Error('socket hang up'));

      const error = await channel
        .send(TOKEN, { title: 'Hola', body: 'Cuerpo' })
        .catch((e) => e);

      expect(error.failureCode).toBe('TRANSIENT');
      expect(error.permanent).toBe(false);
    });

    it('keeps the original provider error as the cause', async () => {
      const original = providerError('messaging/registration-token-not-registered');
      vi.mocked(fcm.send).mockRejectedValueOnce(original);

      const error = await channel
        .send(TOKEN, { title: 'Hola', body: 'Cuerpo' })
        .catch((e) => e);

      expect(error.cause).toBe(original);
      expect(error.message).toContain('provider failed');
    });
  });
});
