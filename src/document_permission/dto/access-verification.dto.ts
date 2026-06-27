import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

export class AccessVerificationDto {
  @IsUUID()
  @IsNotEmpty()
  userId: string;

  @IsUUID()
  @IsNotEmpty()
  documentId: string;

  @IsEnum(['VIEW', 'DOWNLOAD', 'PRINT', 'SHARE', 'EDIT', 'DELETE', 'EXPORT'])
  action:
    | 'VIEW'
    | 'DOWNLOAD'
    | 'PRINT'
    | 'SHARE'
    | 'EDIT'
    | 'DELETE'
    | 'EXPORT';

  context: {
    ipAddress: string;
    userAgent?: string;
    deviceId?: string;
    location?: string;
    sessionId?: string;
    mfaVerified?: boolean;
  };
}
