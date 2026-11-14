import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsArray,
  IsBoolean,
  MaxLength,
  IsDateString,
  Matches,
} from 'class-validator';
import { MedicationFrequency } from '../entity/medication-reminder.entity';

export class CreateMedicationReminderDto {
  @IsNotEmpty()
  @IsString()
  @MaxLength(250)
  medicationName: string;

  @IsNotEmpty()
  @IsString()
  @MaxLength(50)
  dosage: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  unit?: string;

  @IsEnum(MedicationFrequency)
  frequency: MedicationFrequency;

  /** Array of HH:mm strings, e.g. ["08:00", "20:00"] */
  @IsArray()
  @IsString({ each: true })
  @Matches(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/, {
    each: true,
    message: 'Each schedule time must be in HH:mm format',
  })
  scheduleTimes: string[];

  /** Days of week as strings e.g. ["1", "2", "3", "4", "5", "6", "7"] */
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  daysOfWeek?: string[];

  @IsNotEmpty()
  @IsDateString()
  startDate: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  instructions?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  color?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  notes?: string;
}
