import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

export class RecordConsentDto {
  @IsUUID()
  @IsNotEmpty()
  patientId: string;

  @IsEnum([
    'GENERAL_TREATMENT',
    'DATA_SHARING',
    'RESEARCH',
    'TEACHING',
    'EMERGENCY_ACCESS',
    'THIRD_PARTY_SHARING',
  ])
  consentType:
    | 'GENERAL_TREATMENT'
    | 'DATA_SHARING'
    | 'RESEARCH'
    | 'TEACHING'
    | 'EMERGENCY_ACCESS'
    | 'THIRD_PARTY_SHARING';

  @IsString()
  @IsNotEmpty()
  description: string;

  @IsString()
  @IsOptional()
  consentFormUrl?: string;

  @IsString()
  @IsOptional()
  signatureData?: string;

  @IsString()
  @IsOptional()
  ipAddress?: string;

  @IsUUID()
  @IsOptional()
  witnessedBy?: string;

  @IsOptional()
  expiresAt?: string;

  @IsOptional()
  scope?: {
    allowedPurposes?: string[];
    allowedRecipients?: string[];
    allowedDuration?: string;
    restrictions?: string[];
  };
}
