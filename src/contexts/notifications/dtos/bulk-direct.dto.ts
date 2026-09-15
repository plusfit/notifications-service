import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Validate,
  ValidateIf,
  ValidateNested,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import {
  IsStringMapConstraint,
  ItemRecipientsMatchChannelConstraint,
  ItemTitlesRequiredForPushConstraint,
  NOTIFICATION_CHANNELS,
  NotificationChannelKey,
  RecipientListMatchesChannelConstraint,
} from './channel';

/** One personalized recipient: their address and the message built for them. */
export class BulkDirectItemDto {
  @ApiProperty({ example: '+59891234567' })
  @IsString()
  @IsNotEmpty()
  // Channel-specific shape is checked by the parent, which knows the channel.
  to!: string;

  @ApiPropertyOptional({
    example: 'Hola Ana!',
    description: 'Heading. Required for push; ignored by whatsapp',
    maxLength: 200,
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @ApiProperty({ example: 'Hola Ana!' })
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/, { message: 'message must not be blank' })
  @MaxLength(4096)
  message!: string;

  @ApiPropertyOptional({
    example: { url: '/routine/today' },
    description: 'Flat string map delivered with the notification',
  })
  @IsOptional()
  @Validate(IsStringMapConstraint)
  data?: Record<string, string>;
}

/**
 * The two shapes are mutually exclusive: a body carrying both would leave the
 * question "which message wins for a recipient in both lists?" unanswered.
 */
@ValidatorConstraint({ name: 'bulkDirectSingleShape', async: false })
class SingleShapeConstraint implements ValidatorConstraintInterface {
  validate(_: unknown, args: ValidationArguments): boolean {
    const dto = args.object as BulkDirectDto;
    return dto.to === undefined && dto.message === undefined;
  }

  defaultMessage(): string {
    return 'send either items or to+message, not both shapes at once';
  }
}

/**
 * File-less bulk send. Two accepted shapes:
 *
 * - `to` + `message`: one shared message for every recipient (original contract).
 * - `items`: one message per recipient, used by the gym backend when the
 *   campaign template carries variables like {nombre}.
 *
 * The channel decides what a recipient looks like: an E.164 phone for whatsapp,
 * an opaque device token for push.
 */
export class BulkDirectDto {
  @ApiPropertyOptional({
    example: 'whatsapp',
    description: 'Delivery channel; defaults to whatsapp',
    enum: NOTIFICATION_CHANNELS,
  })
  @IsIn([...NOTIFICATION_CHANNELS])
  channel: NotificationChannelKey = 'whatsapp';

  @ApiPropertyOptional({
    example: ['+59891234567', '+59891234568'],
    description: 'Recipients: E.164 phones for whatsapp, device tokens for push',
    type: [String],
  })
  @ValidateIf((dto: BulkDirectDto) => dto.items === undefined)
  @IsArray()
  @ArrayNotEmpty()
  // Hard sanity ceiling; the configurable BULK_MAX_ROWS limit lives in BulkService.
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  @Validate(RecipientListMatchesChannelConstraint)
  to?: string[];

  @ApiPropertyOptional({
    example: 'Hoy toca pierna',
    description: 'Heading for the shared-message shape. Required for push',
    maxLength: 200,
  })
  @ValidateIf((dto: BulkDirectDto) => dto.channel === 'push' && dto.items === undefined)
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/, { message: 'title must not be blank' })
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({
    example: 'Hello from Plus Fit!',
    description: 'Message sent to every recipient; line breaks are preserved',
    maxLength: 4096,
  })
  @ValidateIf((dto: BulkDirectDto) => dto.items === undefined)
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/, { message: 'message must not be blank' })
  @MaxLength(4096)
  message?: string;

  @ApiPropertyOptional({
    example: { url: '/routine/today' },
    description: 'Flat string map delivered with every notification',
  })
  @IsOptional()
  @Validate(IsStringMapConstraint)
  data?: Record<string, string>;

  @ApiPropertyOptional({
    description: 'Per-recipient messages (personalized shape); excludes to+message',
    type: [BulkDirectItemDto],
  })
  @ValidateIf((dto: BulkDirectDto) => dto.items !== undefined)
  @Validate(SingleShapeConstraint)
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(1000)
  @Validate(ItemRecipientsMatchChannelConstraint)
  @Validate(ItemTitlesRequiredForPushConstraint)
  @ValidateNested({ each: true })
  @Type(() => BulkDirectItemDto)
  items?: BulkDirectItemDto[];
}
