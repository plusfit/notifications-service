import {
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

export {
  NOTIFICATION_CHANNELS,
  type NotificationChannelKey,
} from '../../channels/channel-keys';

export const E164_REGEX = /^\+[1-9]\d{1,14}$/;

/**
 * Recipients are channel-shaped: a phone number for WhatsApp, an opaque device
 * token for push. A token carries no structure worth asserting beyond being
 * present, so the only universal rule is "not blank".
 */
export function isValidRecipient(to: unknown, channel: unknown): boolean {
  if (typeof to !== 'string' || to.trim() === '') {
    return false;
  }

  return channel === 'push' ? true : E164_REGEX.test(to);
}

/** Validates a `to` field against the `channel` declared on the same object. */
@ValidatorConstraint({ name: 'recipientMatchesChannel', async: false })
export class RecipientMatchesChannelConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    return isValidRecipient(value, (args.object as { channel?: string }).channel);
  }

  defaultMessage(args: ValidationArguments): string {
    return (args.object as { channel?: string }).channel === 'push'
      ? 'recipient must be a non-empty device token'
      : 'recipient must be in E.164 format (e.g., +598...)';
  }
}

/** Validates a `to` array against the `channel` declared on the same object. */
@ValidatorConstraint({ name: 'recipientListMatchesChannel', async: false })
export class RecipientListMatchesChannelConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    // Shape problems are reported by @IsArray; only judge the contents here.
    if (!Array.isArray(value)) {
      return true;
    }

    const { channel } = args.object as { channel?: string };
    return value.every((recipient) => isValidRecipient(recipient, channel));
  }

  defaultMessage(args: ValidationArguments): string {
    return (args.object as { channel?: string }).channel === 'push'
      ? 'each recipient must be a non-empty device token'
      : 'each recipient must be in E.164 format (e.g., +598...)';
  }
}

/**
 * Validates the `to` of every item against the parent channel. Items cannot
 * check this themselves: class-validator hands a nested object no reference to
 * its parent, and the channel only exists on the parent.
 */
@ValidatorConstraint({ name: 'itemRecipientsMatchChannel', async: false })
export class ItemRecipientsMatchChannelConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    if (!Array.isArray(value)) {
      return true;
    }

    const { channel } = args.object as { channel?: string };
    return value.every((item) => isValidRecipient((item as { to?: unknown })?.to, channel));
  }

  defaultMessage(args: ValidationArguments): string {
    return (args.object as { channel?: string }).channel === 'push'
      ? 'each item must carry a non-empty device token'
      : 'each item must carry a phone in E.164 format (e.g., +598...)';
  }
}

/** Push renders a heading, so every item needs one when the channel is push. */
@ValidatorConstraint({ name: 'itemTitlesRequiredForPush', async: false })
export class ItemTitlesRequiredForPushConstraint implements ValidatorConstraintInterface {
  validate(value: unknown, args: ValidationArguments): boolean {
    const { channel } = args.object as { channel?: string };
    if (channel !== 'push' || !Array.isArray(value)) {
      return true;
    }

    return value.every((item) => {
      const title = (item as { title?: unknown })?.title;
      return typeof title === 'string' && title.trim() !== '';
    });
  }

  defaultMessage(): string {
    return 'each item must carry a non-blank title when the channel is push';
  }
}

/**
 * FCM only transports string values in its data map, so reject anything else
 * here rather than letting the provider fail the send.
 */
@ValidatorConstraint({ name: 'isStringMap', async: false })
export class IsStringMapConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (value === undefined || value === null) {
      return true;
    }

    if (typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }

    return Object.values(value as Record<string, unknown>).every((v) => typeof v === 'string');
  }

  defaultMessage(): string {
    return 'data must be a flat object whose values are all strings';
  }
}
