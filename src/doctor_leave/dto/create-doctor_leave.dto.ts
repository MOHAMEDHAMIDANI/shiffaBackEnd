import {
  ArrayNotEmpty,
  IsArray,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { leave_request_status, leave_type } from 'src/common/enum/all.enum';

export class CreateDoctorLeaveRequestDto {
  @IsUUID()
  @IsNotEmpty()
  doctorId: string;

  @IsUUID()
  @IsOptional()
  clinicId?: string;

  @IsDateString()
  @IsNotEmpty()
  startDate: string;

  @IsDateString()
  @IsNotEmpty()
  endDate: string;

  @IsString()
  @IsOptional()
  reason?: string;

  @IsEnum(leave_type)
  @IsOptional()
  leaveType?: leave_type;

  @IsUUID()
  @IsOptional()
  branchId?: string;

  @IsArray()
  @IsOptional()
  @IsUUID('4', { each: true })
  clinicBranchIds?: string[];

  @IsEnum(leave_request_status)
  @IsOptional()
  status?: leave_request_status;

  @IsUUID()
  @IsOptional()
  approvedById?: string;

  @IsDateString()
  @IsOptional()
  approvedAt?: string;

  @IsString()
  @IsOptional()
  rejectionReason?: string;

  @IsOptional()
  isGlobal?: boolean;

  @IsUUID()
  @IsOptional()
  staffAssignmentId?: string;

  @IsString()
  @IsOptional()
  attachmentUrl?: string;
}
