import { IsOptional, Matches } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export class UpsertDoctorQueueScheduleDto {
  @ApiPropertyOptional({ example: '08:00' })
  @IsOptional()
  @Matches(TIME_REGEX, { message: 'morningOpenTime must be HH:mm format' })
  morningOpenTime?: string | null;

  @ApiPropertyOptional({ example: '12:00' })
  @IsOptional()
  @Matches(TIME_REGEX, { message: 'morningCloseTime must be HH:mm format' })
  morningCloseTime?: string | null;

  @ApiPropertyOptional({ example: '14:00' })
  @IsOptional()
  @Matches(TIME_REGEX, { message: 'afternoonOpenTime must be HH:mm format' })
  afternoonOpenTime?: string | null;

  @ApiPropertyOptional({ example: '18:00' })
  @IsOptional()
  @Matches(TIME_REGEX, { message: 'afternoonCloseTime must be HH:mm format' })
  afternoonCloseTime?: string | null;
}
