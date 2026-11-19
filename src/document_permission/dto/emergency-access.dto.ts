import {
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { Transform } from 'class-transformer';

export class EmergencyAccessDto {
  @IsArray()
  @IsNotEmpty()
  documentIds: string[];

  @IsUUID()
  @IsNotEmpty()
  patientId: string;

  /** Ignored from clients — always the authenticated user (set by the controller). */
  @IsOptional()
  @IsUUID()
  accessedBy: string;

  @IsString()
  @IsNotEmpty()
  justification: string;

  @Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const v = value.toUpperCase().trim();
    if (['LIFE_THREATENING', 'ACUTE_CLINICAL_DETERIORATION'].includes(v)) return 'CARDIAC_EMERGENCY';
    if (['UNCONSCIOUS_PATIENT'].includes(v)) return 'TRAUMA';
    if (['SURGICAL_EMERGENCY'].includes(v)) return 'SURGERY';
    return v;
  })
  @IsEnum([
    'CARDIAC_EMERGENCY',
    'TRAUMA',
    'DRUG_INTERACTION',
    'ALLERGIES',
    'SURGERY',
    'OTHER',
  ])
  emergencyType:
    | 'CARDIAC_EMERGENCY'
    | 'TRAUMA'
    | 'DRUG_INTERACTION'
    | 'ALLERGIES'
    | 'SURGERY'
    | 'OTHER';

  @IsString()
  @IsOptional()
  ipAddress?: string;

  @IsString()
  @IsOptional()
  location?: string;

  @IsString()
  @IsOptional()
  witnessId?: string;
}
