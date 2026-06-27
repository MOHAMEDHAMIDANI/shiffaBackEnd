import {
  IsUUID,
  IsOptional,
  IsString,
  IsDateString,
  IsArray,
  IsEnum,
} from 'class-validator';
import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { inpatient_status } from 'src/common/enum/all.enum';

export class AdmitPatientDto {
  @IsUUID()
  patientId: string;

  @IsUUID()
  doctorId: string;

  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsUUID()
  visitId?: string;

  @IsOptional()
  @IsString()
  roomNumber?: string;

  @IsOptional()
  @IsString()
  bedNumber?: string;

  @IsDateString()
  admissionDate: string;

  @IsOptional()
  @IsString()
  treatmentPlan?: string;

  @IsOptional()
  @IsArray()
  medicationSchedule?: any[];
}

export class UpdateInpatientDto extends PartialType(AdmitPatientDto) {
  @IsOptional()
  @IsEnum(inpatient_status)
  status?: inpatient_status;

  @IsOptional()
  @IsDateString()
  dischargeDate?: string;

  @IsOptional()
  @IsString()
  dischargeSummary?: string;
}

export class AddDailyNoteDto {
  @ApiPropertyOptional()
  @IsString()
  note: string;

  @ApiPropertyOptional()
  @IsOptional()
  vitals?: Record<string, any>;
}
