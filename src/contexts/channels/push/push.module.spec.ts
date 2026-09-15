import { describe, it, expect, vi } from 'vitest';
import { PushModule } from './push.module';
import { PushChannel } from './push.channel';
import { ChannelRegistry } from '../channel.registry';

const buildChannel = (healthy: boolean) =>
  ({ key: 'push', healthy: vi.fn().mockReturnValue(healthy) }) as unknown as PushChannel;

describe('PushModule', () => {
  it('registers the push channel when Firebase credentials are configured', () => {
    const registry = { register: vi.fn() } as unknown as ChannelRegistry;
    const channel = buildChannel(true);

    new PushModule(registry, channel).onModuleInit();

    expect(registry.register).toHaveBeenCalledWith(channel);
  });

  it('leaves push out of the registry when credentials are missing', () => {
    const registry = { register: vi.fn() } as unknown as ChannelRegistry;
    const channel = buildChannel(false);

    new PushModule(registry, channel).onModuleInit();

    expect(registry.register).not.toHaveBeenCalled();
  });
});
