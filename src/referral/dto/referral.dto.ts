import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { ReferralMode, ReferralUrgency } from '../entity/referral.entity';

export class ReferralSharedItemDto {
  @IsIn(['NOTE', 'PRESCRIPTION', 'ORDER', 'LETTER', 'VISIT'])
  kind: 'NOTE' | 'PRESCRIPTION' | 'ORDER' | 'LETTER' | 'VISIT';

  @IsUUID()
  id: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  label?: string;
}

export class CreateReferralDto {
  @IsUUID()
  patientId: string;

  @IsEnum(ReferralMode)
  mode: ReferralMode;

  /** INTERNAL / NETWORK: the receiving doctor (doctor entity id). */
  @IsOptional()
  @IsUUID()
  toDoctorId?: string;

  /** PAPER: free-text recipient. */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  toName?: string;

  @IsOptional()
  @IsUUID()
  visitId?: string;

  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  specialty?: string;

  @IsOptional()
  @IsEnum(ReferralUrgency)
  urgency?: ReferralUrgency;

  @IsString()
  @MinLength(3)
  @MaxLength(2000)
  reason: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  clinicalSummary?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  question?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  sharedDocumentIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ReferralSharedItemDto)
  sharedItems?: ReferralSharedItemDto[];

  /** NETWORK: days of document access granted on accept (default 90). */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  accessDays?: number;
}

export class RespondReferralDto {
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  note?: string;
}
