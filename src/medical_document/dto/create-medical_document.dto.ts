import { IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { security_level, uploader_type } from 'src/common/enum/all.enum';

export class CreateMedicalDocumentDto {
    @IsUUID()
    @IsNotEmpty()
    userId: string;

    @IsUUID()
    @IsOptional()
    clinicId?: string;

    @IsUUID()
    @IsNotEmpty()
    uploaderId: string;

    @IsEnum(uploader_type)
    @IsNotEmpty()
    uploaderType: uploader_type;

    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    documentType: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(200)
    title: string;

    @IsString()
    @IsNotEmpty()
    fileUrl: string;

    @IsString()
    @IsNotEmpty()
    fileHash: string;

    @IsString()
    @IsOptional()
    thumbnailUrl?: string;

    @IsInt()
    @IsNotEmpty()
    fileSize: number;

    @IsString()
    @IsNotEmpty()
    @MaxLength(10)
    fileExtension: string;

    @IsString()
    @IsOptional()
    description?: string;

    @IsUUID()
    @IsOptional()
    appointmentId?: string;

    @IsDateString()
    @IsOptional()
    expiresAt?: string;

    @IsEnum(security_level)
    @IsOptional()
    securityLevel?: security_level;

    @IsBoolean()
    @IsOptional()
    isVerified?: boolean;

    @IsUUID()
    @IsOptional()
    verifiedById?: string;

    @IsArray()
    @IsOptional()
    tags?: string[];

    @IsInt()
    @IsOptional()
    pages?: number;

    @IsDateString()
    @IsNotEmpty()
    documentDate: string;

    @IsString()
    @IsOptional()
    encryptionMetadata?: string;
}


