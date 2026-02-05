import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  IsArray,
  ArrayNotEmpty,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ConflictResolutionStatus } from '../entity/leave_appointment_conflict.entity';

/**
 * DTO for resolving a single conflict
 */
export class ResolveConflictDto {
  @IsEnum(ConflictResolutionStatus)
  resolutionStatus: ConflictResolutionStatus;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  resolutionNote?: string;

  /**
   * Required when resolutionStatus is RESCHEDULED
   */
  @IsUUID()
  @IsOptional()
  rescheduledToAppointmentId?: string;

  /**
   * Required when resolutionStatus is REASSIGNED
   */
  @IsUUID()
  @IsOptional()
  reassignedToDoctorId?: string;
}

/**
 * DTO for resolving a single conflict by ID
 */
export class ResolveConflictByIdDto extends ResolveConflictDto {
  @IsUUID()
  conflictId: string;
}

/**
 * DTO for bulk resolving conflicts
 */
export class BulkResolveConflictsDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID('4', { each: true })
  conflictIds: string[];

  @IsEnum(ConflictResolutionStatus)
  resolutionStatus: ConflictResolutionStatus;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  resolutionNote?: string;
}

/**
 * DTO for cancelling all conflicting appointments at once
 */
export class CancelAllConflictsDto {
  @IsString()
  @IsOptional()
  @MaxLength(500)
  cancellationReason?: string;

  /**
   * Whether to notify patients about the cancellation
   */
  @IsOptional()
  notifyPatients?: boolean;
}
