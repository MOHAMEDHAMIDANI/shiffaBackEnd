import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  IsArray,
  IsDateString,
  IsInt,
  Min,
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

