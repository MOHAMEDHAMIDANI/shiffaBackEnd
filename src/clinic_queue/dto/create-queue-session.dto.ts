import { IsDateString, IsNotEmpty, IsOptional, IsUUID } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateQueueSessionDto {
  @ApiPropertyOptional({ description: 'Doctor UUID (ignored in a branch with one shared queue)' })
  @IsUUID()
  @IsOptional()
  doctorId?: string;

  @ApiProperty({ description: 'Branch UUID' })
  @IsUUID()
  @IsNotEmpty()
  branchId: string;

  @ApiPropertyOptional({
    description: 'Date (defaults to today)',
    example: '2026-02-09',
  })
  @IsDateString()
  @IsOptional()
  date?: string;
}
