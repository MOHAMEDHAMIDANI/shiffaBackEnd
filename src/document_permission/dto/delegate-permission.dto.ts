import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { permission_type, uploader_type } from 'src/common/enum/all.enum';

export class DelegatePermissionDto {
  @IsUUID()
  @IsNotEmpty()
  permissionId: string;

  @IsUUID()
  @IsNotEmpty()
  granteeId: string;

  @IsEnum(uploader_type)
  granteeType: uploader_type;

  @IsEnum(permission_type)
  permission: permission_type;

  /** Ignored from clients: set from the session. */
  @IsOptional()
  @IsUUID()
  delegatedById: string;

  @IsOptional()
  maxDelegationDepth?: number;

  @IsBoolean()
  @IsOptional()
  requireMfa?: boolean;

  @IsBoolean()
  @IsOptional()
  requireDeviceVerification?: boolean;

  @IsString()
  @IsOptional()
  purpose?: string;
}
