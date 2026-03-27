import {
  IsArray,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { permission_type, uploader_type } from 'src/common/enum/all.enum';

export class RequestPermissionDto {
  @IsArray()
  @IsNotEmpty()
  documentIds: string[];

  @IsUUID()
  @IsNotEmpty()
  requestedBy: string;

  @IsUUID()
  @IsNotEmpty()
  granteeId: string;

  @IsEnum(uploader_type)
  @IsOptional()
  granteeType?: uploader_type;

  @IsUUID()
  @IsOptional()
  patientId?: string;

  @IsEnum(permission_type)
  requestedPermission: permission_type;

  @IsString()
  @IsNotEmpty()
  reason: string;

  @IsString()
  @IsOptional()
  clinicalJustification?: string;

  @IsEnum(['URGENT', 'NORMAL', 'LOW'])
  @IsOptional()
  priority?: 'URGENT' | 'NORMAL' | 'LOW';

  @IsDateString()
  @IsOptional()
  requestedExpiryDate?: string;

  @IsOptional()
  requiresPatientConsent?: boolean;
}
