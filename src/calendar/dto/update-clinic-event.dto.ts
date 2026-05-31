import { PartialType } from '@nestjs/mapped-types';
import { CreateClinicEventDto } from './create-clinic-event.dto';
import { IsOptional, IsString, IsUUID, IsEnum, IsNumber, IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ReminderMethod } from '../entities/clinic-event-reminder.entity';

export class UpdateReminderDto {
  @IsOptional()
  @IsUUID()
  id?: string;

  @Type(() => Number)
  @IsNumber()
  offsetMin: number;

  @IsEnum(ReminderMethod)
  method: ReminderMethod;
}

export class UpdateClinicEventDto extends PartialType(CreateClinicEventDto) {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpdateReminderDto)
  reminders?: UpdateReminderDto[];

  @IsOptional()
  @IsString()
  scope?: 'single' | 'future' | 'all';
}
