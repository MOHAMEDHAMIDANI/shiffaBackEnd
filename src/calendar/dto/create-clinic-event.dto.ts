import {
  IsString,
  IsOptional,
  IsEnum,
  IsBoolean,
  IsDateString,
  IsArray,
  ValidateNested,
  IsNumber,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ClinicEventType } from '../entities/clinic-event.entity';
import { ReminderMethod } from '../entities/clinic-event-reminder.entity';

export class CreateReminderDto {
  @IsNumber()
  offsetMin: number;

  @IsEnum(ReminderMethod)
  method: ReminderMethod;
}

export class CreateClinicEventDto {
  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsEnum(ClinicEventType)
  type: ClinicEventType;

  @IsDateString()
  startAt: string;

  @IsDateString()
  endAt: string;

  @IsOptional()
  @IsBoolean()
  allDay?: boolean;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsString()
  repeatRule?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateReminderDto)
  reminders?: CreateReminderDto[];
}
