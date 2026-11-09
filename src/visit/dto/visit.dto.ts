import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  IsArray,
  IsDateString,
  IsInt,
  Min,
  IsObject,
} from 'class-validator';
import { visit_type, visit_status } from 'src/common/enum/all.enum';
import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';

export class CreateVisitDto {
  @ApiProperty()
  @IsUUID()
  patientId: string;

  @ApiProperty()
  @IsUUID()
  doctorId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  appointmentId?: string;

  @ApiPropertyOptional({ enum: visit_type })
  @IsOptional()
  @IsEnum(visit_type)
  visitType?: visit_type;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  visitDate?: string;

  @ApiPropertyOptional({ enum: visit_status })
  @IsOptional()
  @IsEnum(visit_status)
  status?: visit_status;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  chiefComplaint?: string;

  @ApiPropertyOptional()
  @IsOptional()
  vitals?: Record<string, any>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  diagnosis?: any[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  structuredDiagnosis?: any[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  chronicConditions?: any[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  medications?: any[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  procedures?: any[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  referrals?: any[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  attachmentUrls?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  followUpDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  durationMinutes?: number;
}

export class UpdateVisitDto extends PartialType(CreateVisitDto) {}

export class VisitFilterDto {
  @IsOptional()
  @IsUUID()
  patientId?: string;

  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsEnum(visit_status)
  status?: visit_status;

  @IsOptional()
  @IsEnum(visit_type)
  visitType?: visit_type;

  @IsOptional()
  page?: number = 1;

  @IsOptional()
  limit?: number = 20;
}

export class CreateVisitLetterDto {
  @ApiProperty()
  @IsUUID()
  patientId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  catalogItemId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  category?: string;

  @ApiProperty()
  @IsString()
  title: string;

  @ApiProperty()
  @IsString()
  body: string;

  @ApiPropertyOptional()
  @IsOptional()
  variables?: Record<string, any>;

  @ApiPropertyOptional()
  @IsOptional()
  includeInReport?: boolean;
}

/**
 * Live preview of a letter that is being written (nothing is saved).
 * Either `letterId` (editing an existing letter) or `patientId` is required.
 */
export class LetterPreviewDto {
  @IsOptional()
  @IsUUID()
  letterId?: string;

  @IsOptional()
  @IsUUID()
  visitId?: string;

  @IsOptional()
  @IsUUID()
  patientId?: string;

  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  body?: string;

  /** Unsaved print settings (sanitised server-side). */
  @IsOptional()
  @IsObject()
  printConfig?: Record<string, any>;
}

/**
 * Live preview of the consultation report with the doctor's unsaved edits
 * (nothing is saved). Mirrors the fields the consultation page edits.
 */
export class ReportPreviewDto {
  @IsOptional()
  @IsEnum(visit_type)
  visitType?: visit_type;

  @IsOptional()
  @IsString()
  chiefComplaint?: string;

  @IsOptional()
  @IsObject()
  vitals?: Record<string, any>;

  @IsOptional()
  @IsArray()
  diagnosis?: any[];

  @IsOptional()
  @IsArray()
  structuredDiagnosis?: any[];

  @IsOptional()
  @IsArray()
  chronicConditions?: any[];

  /** Clinical note being written: title, content, summary, followUpInstructions, prescriptionDetails, nextAppointmentDate. */
  @IsOptional()
  @IsObject()
  note?: Record<string, any>;

  /** Unsaved print settings (sanitised server-side). */
  @IsOptional()
  @IsObject()
  printConfig?: Record<string, any>;
}
