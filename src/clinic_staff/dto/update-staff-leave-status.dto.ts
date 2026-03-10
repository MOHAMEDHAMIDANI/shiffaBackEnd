import { IsString, IsOptional } from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateStaffLeaveStatusDto {
  @ApiPropertyOptional({ description: 'Reason for rejecting the leave' })
  @IsOptional()
  @IsString()
  rejectionReason?: string;
}
