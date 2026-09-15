import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, it, expect } from 'vitest';
import { BulkDirectDto } from './bulk-direct.dto';

/**
 * Contract for the file-less bulk send. The gym backend posts a JSON body of
 * already-normalized E.164 phones plus one message, replacing the CSV
 * download/upload round trip that used to mangle multiline campaigns.
 */
describe('BulkDirectDto', () => {
  const MULTILINE_MESSAGE = [
    '*PLUSFIT A CORRER!!!*',
    '',
    '- Todos vamos por los 7 km',
    '- Medallas para todos',
  ].join('\n');

  async function validationErrorsOf(payload: Record<string, unknown>) {
    return validate(plainToInstance(BulkDirectDto, payload));
  }

  it('accepts a list of E.164 phones and a message', async () => {
    const errors = await validationErrorsOf({
      to: ['+59891234567', '+59891234568'],
      message: 'Hola',
    });

    expect(errors).toHaveLength(0);
  });

  it('accepts a multiline campaign message', async () => {
    const errors = await validationErrorsOf({
      to: ['+59891234567'],
      message: MULTILINE_MESSAGE,
    });

    expect(errors).toHaveLength(0);
  });

  it('rejects an empty recipient list', async () => {
    const errors = await validationErrorsOf({ to: [], message: 'Hola' });

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('to');
  });

  it('rejects a missing recipient list', async () => {
    const errors = await validationErrorsOf({ message: 'Hola' });

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('to');
  });

  it('rejects a phone that is not E.164', async () => {
    const errors = await validationErrorsOf({
      to: ['+59891234567', '099123456'],
      message: 'Hola',
    });

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('to');
  });

  it('rejects a recipient that is not a string', async () => {
    const errors = await validationErrorsOf({
      to: ['+59891234567', 59891234568],
      message: 'Hola',
    });

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('to');
  });

  it('rejects an empty message', async () => {
    const errors = await validationErrorsOf({ to: ['+59891234567'], message: '' });

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('message');
  });

  it('rejects a whitespace-only message', async () => {
    const errors = await validationErrorsOf({ to: ['+59891234567'], message: '  \n  ' });

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('message');
  });

  it('rejects a message longer than 4096 characters', async () => {
    const errors = await validationErrorsOf({
      to: ['+59891234567'],
      message: 'a'.repeat(4097),
    });

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('message');
  });

  it('accepts a message of exactly 4096 characters', async () => {
    const errors = await validationErrorsOf({
      to: ['+59891234567'],
      message: 'a'.repeat(4096),
    });

    expect(errors).toHaveLength(0);
  });

  /**
   * Hard sanity ceiling against a runaway payload. The configurable
   * BULK_MAX_ROWS limit is enforced by BulkService, which knows the config;
   * the DTO only guards against something absurd reaching that far.
   */
  it('rejects more than 1000 recipients outright', async () => {
    const to = Array.from({ length: 1001 }, (_, i) => `+5989${String(i).padStart(7, '0')}`);

    const errors = await validationErrorsOf({ to, message: 'Hola' });

    expect(errors.length).toBeGreaterThan(0);
    expect(errors[0].property).toBe('to');
  });

  /**
   * Personalized sends: one message per recipient, built by the gym backend
   * when the campaign template carries {nombre}. XOR with to+message — the
   * two shapes must not be mixed in one body.
   */
  describe('per-recipient items', () => {
    it('accepts items with a message per recipient and no shared fields', async () => {
      const errors = await validationErrorsOf({
        items: [
          { to: '+59891234567', message: 'Hola Ana' },
          { to: '+59891234568', message: 'Hola Beto' },
        ],
      });

      expect(errors).toHaveLength(0);
    });

    it('rejects an item whose phone is not E.164', async () => {
      const errors = await validationErrorsOf({
        items: [{ to: '099123456', message: 'Hola' }],
      });

      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].property).toBe('items');
    });

    it('rejects an item with a blank message', async () => {
      const errors = await validationErrorsOf({
        items: [{ to: '+59891234567', message: '   ' }],
      });

      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].property).toBe('items');
    });

    it('rejects an empty items array', async () => {
      const errors = await validationErrorsOf({ items: [] });

      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].property).toBe('items');
    });

    it('rejects more than 1000 items outright', async () => {
      const items = Array.from({ length: 1001 }, (_, i) => ({
        to: `+5989${String(i).padStart(7, '0')}`,
        message: 'Hola',
      }));

      const errors = await validationErrorsOf({ items });

      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].property).toBe('items');
    });

    it('rejects a body with neither shape', async () => {
      const errors = await validationErrorsOf({});

      expect(errors.length).toBeGreaterThan(0);
    });

    it('rejects a body mixing items with the shared-message shape', async () => {
      const errors = await validationErrorsOf({
        items: [{ to: '+59891234567', message: 'Hola Ana' }],
        to: ['+59891234568'],
        message: 'Hola',
      });

      expect(errors.length).toBeGreaterThan(0);
    });
  });

  /**
   * Contract fixtures shared with the gym backend, which asserts these exact
   * values in its own bulk-send spec. They are duplicated on purpose: importing
   * across repos is not possible in either test runner, so the boundary is
   * pinned from both sides instead. If one side drifts, one suite goes red.
   */
  describe('the payload the gym backend actually posts', () => {
    /** Output of toUruguayE164 over the messy formats the gym database holds. */
    const GYM_NORMALIZED_PHONES = [
      '+59899123456',
      '+59899123457',
      '+59899123458',
      '+59899123459',
      '+59899123460',
      '+59899123461',
    ];

    /** Output of normalizeWhatsAppMessage over a pasted campaign. */
    const GYM_NORMALIZED_MESSAGE = [
      '*PLUSFIT A CORRER!!!*',
      '',
      '- Todos nosotros CARRERAS FIT vamos por los 7 km',
      '- Circuito totalmente renovado.',
      '1. Completar el formulario',
      '',
      'Consultas: escribi "hola" al referente, o al 099 123 456; te contestamos.',
      '',
      'https://encarrera.uy/formulario-inscripcion-la-sierra-trail-grupos',
    ].join('\n');

    it('accepts the resolved phones exactly as the gym backend emits them', async () => {
      const errors = await validationErrorsOf({
        to: GYM_NORMALIZED_PHONES,
        message: 'Hola',
      });

      expect(errors).toHaveLength(0);
    });

    it('accepts a full normalized campaign body', async () => {
      const errors = await validationErrorsOf({
        to: GYM_NORMALIZED_PHONES,
        message: GYM_NORMALIZED_MESSAGE,
      });

      expect(errors).toHaveLength(0);
    });

    it('accepts a 500 recipient batch, the size the CSV flow could never send at once', async () => {
      const to = Array.from(
        { length: 500 },
        (_, i) => `+5989912${String(i).padStart(4, '0')}`,
      );

      const errors = await validationErrorsOf({ to, message: GYM_NORMALIZED_MESSAGE });

      expect(errors).toHaveLength(0);
    });

    /**
     * The gym backend normalizes CR out of the message. Should that ever stop
     * happening the DTO would still accept it, so this documents that the guard
     * lives upstream rather than pretending it lives here.
     */
    it('does not itself reject a body that still carries carriage returns', async () => {
      const errors = await validationErrorsOf({
        to: GYM_NORMALIZED_PHONES,
        message: 'uno\r\ndos',
      });

      expect(errors).toHaveLength(0);
    });
  });

  /**
   * Push addresses devices, not phones, so the recipient rule has to follow the
   * channel. The default stays whatsapp so every existing caller is unaffected.
   */
  describe('push channel', () => {
    const TOKEN = 'fGx9_kQ2:APA91bH-opaque-device-token';
    const OTHER_TOKEN = 'dQw4_w9Wg:APA91bX-another-device-token';

    const propertiesOf = async (payload: Record<string, unknown>) =>
      (await validationErrorsOf(payload)).map((e) => e.property);

    it('defaults to whatsapp when no channel is given', async () => {
      const dto = plainToInstance(BulkDirectDto, { to: ['+59891234567'], message: 'Hola' });

      expect(dto.channel).toBe('whatsapp');
    });

    it('rejects an unknown channel', async () => {
      expect(
        await propertiesOf({ channel: 'telegram', to: ['+59891234567'], message: 'Hola' }),
      ).toContain('channel');
    });

    it('accepts device tokens in the shared-message shape', async () => {
      const errors = await validationErrorsOf({
        channel: 'push',
        to: [TOKEN, OTHER_TOKEN],
        title: 'Hoy toca pierna',
        message: 'Tu rutina te espera',
      });

      expect(errors).toHaveLength(0);
    });

    it('still rejects device tokens when the channel is whatsapp', async () => {
      expect(await propertiesOf({ to: [TOKEN], message: 'Hola' })).toContain('to');
    });

    it('rejects a blank device token', async () => {
      expect(
        await propertiesOf({ channel: 'push', to: ['   '], title: 'Hoy', message: 'Hola' }),
      ).toContain('to');
    });

    it('requires a title for the shared-message shape', async () => {
      expect(
        await propertiesOf({ channel: 'push', to: [TOKEN], message: 'Hola' }),
      ).toContain('title');
    });

    it('accepts device tokens in the per-recipient shape', async () => {
      const errors = await validationErrorsOf({
        channel: 'push',
        items: [
          { to: TOKEN, title: 'Hola Ana', message: 'Hoy toca pierna' },
          { to: OTHER_TOKEN, title: 'Hola Luis', message: 'Hoy toca espalda' },
        ],
      });

      expect(errors).toHaveLength(0);
    });

    it('requires a title on every item when the channel is push', async () => {
      expect(
        await propertiesOf({
          channel: 'push',
          items: [
            { to: TOKEN, title: 'Hola Ana', message: 'Hoy toca pierna' },
            { to: OTHER_TOKEN, message: 'Hoy toca espalda' },
          ],
        }),
      ).toContain('items');
    });

    it('rejects an item token that is blank', async () => {
      expect(
        await propertiesOf({
          channel: 'push',
          items: [{ to: '  ', title: 'Hola', message: 'Hola' }],
        }),
      ).toContain('items');
    });

    it('carries an optional data map', async () => {
      const errors = await validationErrorsOf({
        channel: 'push',
        to: [TOKEN],
        title: 'Hoy toca pierna',
        message: 'Tu rutina te espera',
        data: { url: '/routine/today' },
      });

      expect(errors).toHaveLength(0);
    });

    it('rejects a data map with non-string values', async () => {
      expect(
        await propertiesOf({
          channel: 'push',
          to: [TOKEN],
          title: 'Hoy',
          message: 'Hola',
          data: { attempts: 3 },
        }),
      ).toContain('data');
    });

    it('carries an optional data map per item', async () => {
      const errors = await validationErrorsOf({
        channel: 'push',
        items: [
          { to: TOKEN, title: 'Hola Ana', message: 'Hoy toca pierna', data: { url: '/r/1' } },
        ],
      });

      expect(errors).toHaveLength(0);
    });

    it('does not require a title for whatsapp items', async () => {
      const errors = await validationErrorsOf({
        items: [{ to: '+59891234567', message: 'Hola Ana' }],
      });

      expect(errors).toHaveLength(0);
    });
  });
});
