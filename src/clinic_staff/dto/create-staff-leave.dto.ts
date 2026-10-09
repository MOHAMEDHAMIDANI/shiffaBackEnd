import {
  IsEnum,
  IsUUID,
  IsDateString,
  IsOptional,
  IsString,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { leave_type } from 'src/common/enum/all.enum';

export class CreateStaffLeaveDto {
  @ApiProperty({ description: 'The UUID of the staff member' })
  @IsUUID()
  staffId: string;

  @ApiProperty({ description: 'Start date of the leave' })
  @IsDateString()
  startDate: Date;

  @ApiProperty({ description: 'End date of the leave' })
  @IsDateString()
  endDate: Date;

  @ApiProperty({ enum: leave_type, description: 'Type of leave' })
  @IsEnum(leave_type)
  leaveType: leave_type;

  @ApiPropertyOptional({ description: 'Reason for the leave' })
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiPropertyOptional({ description: 'The UUID of the branch' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({ description: 'Proof or document attachment URL' })
  @IsOptional()
  @IsString()
  attachmentUrl?: string;
}
