import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, it, expect } from 'vitest';
import { SendNotificationDto } from './send.dto';

/**
 * The recipient is channel-shaped: a phone for WhatsApp, an opaque device token
 * for push. Validation has to switch on the channel instead of assuming E.164.
 */
describe('SendNotificationDto', () => {
  const errorsOf = (payload: Record<string, unknown>) =>
    validate(plainToInstance(SendNotificationDto, payload));

  const propertiesOf = async (payload: Record<string, unknown>) =>
    (await errorsOf(payload)).map((e) => e.property);

  const PHONE = '+59891234567';
  const TOKEN = 'fGx9_kQ2:APA91bH-opaque-device-token';

  describe('channel', () => {
    it('accepts whatsapp', async () => {
      expect(await errorsOf({ channel: 'whatsapp', to: PHONE, message: 'Hola' })).toHaveLength(
        0,
      );
    });

    it('accepts push', async () => {
      expect(
        await errorsOf({ channel: 'push', to: TOKEN, title: 'Hoy', message: 'Hola' }),
      ).toHaveLength(0);
    });

    it('rejects an unknown channel', async () => {
      expect(await propertiesOf({ channel: 'telegram', to: PHONE, message: 'Hola' })).toContain(
        'channel',
      );
    });
  });

  describe('recipient for whatsapp', () => {
    it('requires E.164', async () => {
      expect(
        await propertiesOf({ channel: 'whatsapp', to: '099123456', message: 'Hola' }),
      ).toContain('to');
    });

    it('rejects a device token', async () => {
      expect(await propertiesOf({ channel: 'whatsapp', to: TOKEN, message: 'Hola' })).toContain(
        'to',
      );
    });
  });

  describe('recipient for push', () => {
    it('accepts an opaque device token', async () => {
      expect(
        await errorsOf({ channel: 'push', to: TOKEN, title: 'Hoy', message: 'Hola' }),
      ).toHaveLength(0);
    });

    it('rejects an empty token', async () => {
      expect(
        await propertiesOf({ channel: 'push', to: '', title: 'Hoy', message: 'Hola' }),
      ).toContain('to');
    });

    it('rejects a blank token', async () => {
      expect(
        await propertiesOf({ channel: 'push', to: '   ', title: 'Hoy', message: 'Hola' }),
      ).toContain('to');
    });
  });

  describe('title', () => {
    it('is required for push', async () => {
      expect(await propertiesOf({ channel: 'push', to: TOKEN, message: 'Hola' })).toContain(
        'title',
      );
    });

    it('is rejected when blank for push', async () => {
      expect(
        await propertiesOf({ channel: 'push', to: TOKEN, title: '  ', message: 'Hola' }),
      ).toContain('title');
    });

    it('is optional for whatsapp', async () => {
      expect(await errorsOf({ channel: 'whatsapp', to: PHONE, message: 'Hola' })).toHaveLength(
        0,
      );
    });
  });

  describe('data', () => {
    it('accepts a flat map of strings', async () => {
      expect(
        await errorsOf({
          channel: 'push',
          to: TOKEN,
          title: 'Hoy',
          message: 'Hola',
          data: { url: '/routine/today', ruleKey: 'routineDay' },
        }),
      ).toHaveLength(0);
    });

    it('rejects non-string values, which FCM cannot carry', async () => {
      expect(
        await propertiesOf({
          channel: 'push',
          to: TOKEN,
          title: 'Hoy',
          message: 'Hola',
          data: { attempts: 3 },
        }),
      ).toContain('data');
    });

    it('is optional', async () => {
      expect(
        await errorsOf({ channel: 'push', to: TOKEN, title: 'Hoy', message: 'Hola' }),
      ).toHaveLength(0);
    });
  });
});
