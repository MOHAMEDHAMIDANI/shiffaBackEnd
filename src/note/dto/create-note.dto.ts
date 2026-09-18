import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { document_status } from 'src/common/enum/all.enum';

/**
 * DTO for creating clinical notes attached to patient records
 * Doctors can create notes containing clinical observations, treatment plans, etc.
 */
export class CreateNoteDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @IsString()
  @IsNotEmpty()
  content: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  noteType: string;

  @IsUUID()
  @IsNotEmpty()
  patientId: string;

  @IsUUID()
  @IsOptional()
  appointmentId?: string;

  @IsUUID()
  @IsOptional()
  userId?: string;

  @IsUUID()
  @IsNotEmpty()
  branchId: string;

  @IsUUID()
  @IsOptional()
  clinicId?: string;

  @IsUUID()
  @IsOptional()
  doctorId?: string;

  @IsBoolean()
  @IsOptional()
  isAfterVisitNote?: boolean;

  @IsUUID()
  @IsOptional()
  visitId?: string;

  @IsString()
  @IsOptional()
  summary?: string;

  @IsString()
  @IsOptional()
  followUpInstructions?: string;

  @IsString()
  @IsOptional()
  prescriptionDetails?: string;

  @IsArray()
  @IsOptional()
  diagnosisCodes?: string[];

  @IsEnum(document_status)
  @IsOptional()
  status?: document_status;

  @IsString()
  @IsOptional()
  signatureUrl?: string;

  @IsBoolean()
  @IsOptional()
  isPatientAcknowledged?: boolean;

  @IsBoolean()
  @IsOptional()
  isVisibleToPatient?: boolean;

  @IsDateString()
  @IsOptional()
  nextAppointmentDate?: string;
}
