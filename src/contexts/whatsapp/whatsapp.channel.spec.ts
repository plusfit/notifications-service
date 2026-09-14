import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { WhatsAppChannel } from './whatsapp.channel';
import { WhatsAppService } from './whatsapp.service';
import { EnvVars } from '../../config/env.validation';

describe('WhatsAppChannel', () => {
  let channel: WhatsAppChannel;
  let sendMessage: ReturnType<typeof vi.fn>;
  let whatsappService: WhatsAppService;

  const configService = {
    get: vi.fn().mockImplementation((key: string) => {
      if (key === 'CB_WHATSAPP_THRESHOLD_PCT') return 50;
      if (key === 'CB_WHATSAPP_RESET_TIMEOUT_MS') return 30000;
      return null;
    }),
  } as unknown as ConfigService<EnvVars, true>;

  beforeEach(() => {
    sendMessage = vi.fn().mockResolvedValue({ key: { id: 'wamid.ABC' } });
    whatsappService = {
      isConnected: vi.fn().mockReturnValue(true),
      getSocket: vi.fn().mockReturnValue({ sendMessage }),
    } as unknown as WhatsAppService;

    channel = new WhatsAppChannel(whatsappService, configService);
  });

  it('exposes the whatsapp key', () => {
    expect(channel.key).toBe('whatsapp');
  });

  it('sends the payload body as the message text', async () => {
    const result = await channel.send('+59891234567', { body: 'Hola Nahuel' });

    expect(sendMessage).toHaveBeenCalledWith('59891234567@s.whatsapp.net', {
      text: 'Hola Nahuel',
    });
    expect(result.providerMessageId).toBe('wamid.ABC');
    expect(result.sentAt).toBeInstanceOf(Date);
    expect(result.metadata).toEqual({ jid: '59891234567@s.whatsapp.net' });
  });

  it('ignores payload fields it does not render', async () => {
    await channel.send('+59891234567', {
      body: 'Hola',
      title: 'Ignored title',
      data: { url: '/routine' },
    });

    expect(sendMessage).toHaveBeenCalledWith('59891234567@s.whatsapp.net', {
      text: 'Hola',
    });
  });

  it('strips non-digit characters when building the jid', async () => {
    await channel.send('+598 9123-4567', { body: 'Hola' });

    expect(sendMessage).toHaveBeenCalledWith('59891234567@s.whatsapp.net', {
      text: 'Hola',
    });
  });

  it('fails when the service is not connected', async () => {
    vi.mocked(whatsappService.isConnected).mockReturnValue(false);

    await expect(channel.send('+59891234567', { body: 'Hola' })).rejects.toThrow(
      'WhatsApp service is not connected',
    );
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('reports healthy only when connected and the breaker is closed', () => {
    expect(channel.healthy()).toBe(true);

    vi.mocked(whatsappService.isConnected).mockReturnValue(false);
    expect(channel.healthy()).toBe(false);
  });
});
