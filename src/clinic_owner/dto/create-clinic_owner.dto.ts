import { IsBoolean, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateClinicOwnerDto {
    @IsUUID()
    @IsNotEmpty()
    userId: string;

    @IsString()
    @IsOptional()
    @MaxLength(100)
    businessLicense?: string;

    @IsString()
    @IsOptional()
    taxId?: string;

    @IsBoolean()
    @IsOptional()
    isVerified?: boolean;
}


