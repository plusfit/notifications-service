import { Module, OnModuleInit, Logger } from '@nestjs/common';
import { ChannelRegistry } from '../channel.registry';
import { FcmClient } from './fcm.client';
import { PushChannel } from './push.channel';

/**
 * Wires the push channel.
 *
 * Registration is conditional: without a Firebase service account the channel
 * stays out of the registry, so a request for `channel: 'push'` fails fast with
 * a clear "channel not found" instead of erroring on every send.
 */
@Module({
  providers: [FcmClient, PushChannel],
  exports: [PushChannel],
})
export class PushModule implements OnModuleInit {
  private readonly logger = new Logger(PushModule.name);

  constructor(
    private readonly registry: ChannelRegistry,
    private readonly pushChannel: PushChannel,
  ) {}

  onModuleInit() {
    if (!this.pushChannel.healthy()) {
      this.logger.warn('Push channel not registered: Firebase credentials are missing');
      return;
    }

    this.registry.register(this.pushChannel);
    this.logger.log('Push channel registered');
  }
}
