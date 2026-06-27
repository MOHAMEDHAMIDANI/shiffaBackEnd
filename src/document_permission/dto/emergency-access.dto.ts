import {
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

export class EmergencyAccessDto {
  @IsArray()
  @IsNotEmpty()
  documentIds: string[];

  @IsUUID()
  @IsNotEmpty()
  patientId: string;

  @IsUUID()
  @IsNotEmpty()
  accessedBy: string;

  @IsString()
  @IsNotEmpty()
  justification: string;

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
  @IsNotEmpty()
  ipAddress: string;

  @IsString()
  @IsOptional()
  location?: string;

  @IsString()
  @IsOptional()
  witnessId?: string;
}
