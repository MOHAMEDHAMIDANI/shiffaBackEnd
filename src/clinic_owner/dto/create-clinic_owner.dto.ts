import { IsString, IsBoolean, IsOptional, IsInt, Min } from 'class-validator';

export class CreateClinicOwnerDto {
    @IsString()
    @IsOptional()
    businessLicense?: string;

    @IsString()
    @IsOptional()
    taxId?: string;

    @IsOptional()
    @IsBoolean()
    isVerified?: boolean = false;

    @IsOptional()
    @IsInt()
    @Min(1)
    maxClinics?: number = 1;
}