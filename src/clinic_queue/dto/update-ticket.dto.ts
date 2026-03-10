import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { queue_ticket_status } from 'src/common/enum/all.enum';

export class UpdateTicketStatusDto {
  @ApiProperty({ description: 'New ticket status', enum: queue_ticket_status })
  @IsEnum(queue_ticket_status)
  @IsNotEmpty()
  status: queue_ticket_status;

  @ApiPropertyOptional({ description: 'Notes' })
  @IsString()
  @IsOptional()
  notes?: string;

  @ApiPropertyOptional({ description: 'Hold reason' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  holdReason?: string;
}

export class TransferTicketDto {
  @ApiProperty({ description: 'Target queue session UUID' })
  @IsUUID()
  @IsNotEmpty()
  targetQueueSessionId: string;

  @ApiPropertyOptional({ description: 'Transfer reason' })
  @IsString()
  @IsOptional()
  reason?: string;
}

export class HoldTicketDto {
  @ApiPropertyOptional({ description: 'Reason for hold' })
  @IsString()
  @IsOptional()
  @MaxLength(255)
  holdReason?: string;
}
