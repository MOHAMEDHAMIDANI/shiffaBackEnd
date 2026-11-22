import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { permission_type, uploader_type } from 'src/common/enum/all.enum';

export class GrantPermissionDto {
  @IsUUID()
  @IsNotEmpty()
  documentId: string;

  @IsUUID()
  @IsNotEmpty()
  granteeId: string;

  @IsEnum(uploader_type)
  granteeType: uploader_type;

  @IsEnum(permission_type)
  permission: permission_type;

  @IsDateString()
  @IsNotEmpty()
  expiresAt: string;

  /** Ignored from clients: set from the session. */
  @IsOptional()
  @IsUUID()
  grantedById: string;

  @IsUUID()
  @IsNotEmpty()
  patientId: string;

  @IsString()
  @IsOptional()
  purpose?: string;

  @IsBoolean()
  @IsOptional()
  canDelegate?: boolean;

  @IsOptional()
  maxDelegationDepth?: number;

  @IsArray()
  @IsOptional()
  allowedActions?: string[];

  @IsBoolean()
  @IsOptional()
  requireMfa?: boolean;

  @IsBoolean()
  @IsOptional()
  requireDeviceVerification?: boolean;

  @IsBoolean()
  @IsOptional()
  notifyOnAccess?: boolean;

  @IsBoolean()
  @IsOptional()
  notifyPatientOnGrant?: boolean;

  @IsString()
  @IsOptional()
  legalBasis?: string;
}
