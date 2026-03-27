import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  queue_session_status,
  queue_ticket_status,
} from 'src/common/enum/all.enum';

export class QueueFilterDto {
  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  branchId?: string;

  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  doctorId?: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  date?: string;

  @ApiPropertyOptional({ enum: queue_session_status })
  @IsEnum(queue_session_status)
  @IsOptional()
  sessionStatus?: queue_session_status;

  @ApiPropertyOptional({ enum: queue_ticket_status })
  @IsEnum(queue_ticket_status)
  @IsOptional()
  ticketStatus?: queue_ticket_status;
}

export class QueueStatsQueryDto {
  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  branchId?: string;

  @ApiPropertyOptional()
  @IsUUID()
  @IsOptional()
  doctorId?: string;

  @ApiPropertyOptional({ example: '2026-01-01' })
  @IsDateString()
  dateFrom: string;

  @ApiPropertyOptional({ example: '2026-02-09' })
  @IsDateString()
  dateTo: string;

  @ApiPropertyOptional({
    description: 'Group by period',
    enum: ['day', 'week', 'month'],
  })
  @IsString()
  @IsOptional()
  groupBy?: 'day' | 'week' | 'month';
}
