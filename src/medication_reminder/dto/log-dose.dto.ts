import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  IsDateString,
  MaxLength,
} from 'class-validator';
import { DoseStatus } from '../entity/medication-log.entity';

export class LogDoseDto {
  @IsNotEmpty()
  @IsUUID()
  reminderId: string;

  /** The scheduled ISO timestamp for this specific dose */
  @IsNotEmpty()
  @IsDateString()
  scheduledFor: string;

  @IsEnum(DoseStatus)
  status: DoseStatus;

  @IsOptional()
  @IsDateString()
  takenAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  notes?: string;
}
