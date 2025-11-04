import { IsBoolean, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateClinicBranchDto {
    @IsUUID()
    @IsNotEmpty()
    clinicId: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(200)
    name: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(255)
    address: string;

    @IsString()
    @IsOptional()
    @MaxLength(100)
    wilaya?: string;

    @IsString()
    @IsOptional()
    @MaxLength(100)
    commune?: string;

    @IsNumber()
    @IsNotEmpty()
    latitude: number;

    @IsNumber()
    @IsNotEmpty()
    longitude: number;

    @IsString()
    @IsOptional()
    @MaxLength(20)
    phoneNumber?: string;

    @IsBoolean()
    @IsOptional()
    isActive?: boolean;
}


