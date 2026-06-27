import {
  IsEnum,
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DaysOfTheWeek } from 'src/common/enum/all.enum';

export class CreateStaffScheduleDto {
  @ApiProperty({ description: 'The UUID of the staff member' })
  @IsUUID()
  staffId: string;

  @ApiProperty({ enum: DaysOfTheWeek, description: 'Day of the week' })
  @IsEnum(DaysOfTheWeek)
  dayOfWeek: DaysOfTheWeek;

  @ApiPropertyOptional({ description: 'Is it a working day?', default: true })
  @IsOptional()
  @IsBoolean()
  isWorkingDay?: boolean;

  @ApiPropertyOptional({ description: 'Start time in HH:mm format' })
  @IsOptional()
  @IsString()
  startTime?: string;

  @ApiPropertyOptional({ description: 'End time in HH:mm format' })
  @IsOptional()
  @IsString()
  endTime?: string;

  @ApiPropertyOptional({ description: 'Break start time in HH:mm format' })
  @IsOptional()
  @IsString()
  breakStartTime?: string;

  @ApiPropertyOptional({ description: 'Break end time in HH:mm format' })
  @IsOptional()
  @IsString()
  breakEndTime?: string;
}
