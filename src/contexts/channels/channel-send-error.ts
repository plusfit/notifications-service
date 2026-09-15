/**
 * Why a channel could not deliver a notification.
 *
 * - `UNREGISTERED`: the recipient address is dead (uninstalled app, revoked
 *   permission). The caller should stop addressing it.
 * - `INVALID_ARGUMENT`: the message or the address was malformed. Retrying the
 *   same input will fail again.
 * - `TRANSIENT`: the provider was momentarily unable to accept the message.
 */
export type ChannelFailureCode = 'UNREGISTERED' | 'INVALID_ARGUMENT' | 'TRANSIENT';

/**
 * Error a channel raises when a send fails, carrying enough information for the
 * dispatch layer to decide between retrying and giving up. Channels classify;
 * the dispatcher acts on the classification.
 */
export class ChannelSendError extends Error {
  constructor(
    message: string,
    readonly failureCode: ChannelFailureCode,
    readonly permanent: boolean,
    readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'ChannelSendError';
  }
}
