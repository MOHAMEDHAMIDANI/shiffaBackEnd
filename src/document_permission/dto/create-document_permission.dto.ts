import { IsBoolean, IsDateString, IsEnum, IsNotEmpty, IsOptional, IsUUID } from 'class-validator';
import { permission_type, uploader_type } from 'src/common/enum/all.enum';

export class CreateDocumentPermissionDto {
    @IsUUID()
    @IsOptional()
    documentId?: string;

    @IsUUID()
    @IsNotEmpty()
    granteeId: string;

    @IsEnum(uploader_type)
    @IsNotEmpty()
    granteeType: uploader_type;

    @IsEnum(permission_type)
    @IsNotEmpty()
    permission: permission_type;

    @IsDateString()
    @IsOptional()
    expiresAt?: string;

    @IsUUID()
    @IsNotEmpty()
    grantedById: string;

    @IsDateString()
    @IsOptional()
    revokedAt?: string;

    @IsOptional()
    revokeReason?: string;

    @IsBoolean()
    @IsOptional()
    isActive?: boolean;
}


