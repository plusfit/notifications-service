import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Validate,
  ValidateIf,
} from 'class-validator';
import {
  IsStringMapConstraint,
  NOTIFICATION_CHANNELS,
  NotificationChannelKey,
  RecipientMatchesChannelConstraint,
} from './channel';

export class SendNotificationDto {
  @ApiProperty({
    example: 'whatsapp',
    description: 'The delivery channel for the notification',
    enum: NOTIFICATION_CHANNELS,
  })
  @IsIn([...NOTIFICATION_CHANNELS])
  channel!: NotificationChannelKey;

  @ApiProperty({
    example: '+59891234567',
    description: 'E.164 phone number for whatsapp, or a device token for push',
  })
  @IsString()
  @IsNotEmpty()
  @Validate(RecipientMatchesChannelConstraint)
  to!: string;

  @ApiPropertyOptional({
    example: 'Hoy toca pierna',
    description: 'Heading. Required for push; ignored by whatsapp',
    maxLength: 200,
  })
  @ValidateIf((dto: SendNotificationDto) => dto.channel === 'push')
  @IsString()
  @IsNotEmpty()
  @Matches(/\S/, { message: 'title must not be blank' })
  @MaxLength(200)
  title?: string;

  @ApiProperty({
    example: 'Hello from Plus Fit!',
    description: 'The text message to be sent (max 1000 characters)',
    maxLength: 1000,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  message!: string;

  @ApiPropertyOptional({
    example: { url: '/routine/today' },
    description: 'Flat string map delivered with the notification, e.g. a deep link',
  })
  @IsOptional()
  @Validate(IsStringMapConstraint)
  data?: Record<string, string>;
}
