import {
    IsArray,
    IsEmail,
    IsInt,
    IsNotEmpty,
    IsOptional,
    IsString,
    Matches,
    Max,
    Min,
} from 'class-validator';

export class CreateClinicApplicationDto {
    @IsString()
    @IsNotEmpty()
    clinicName: string;

    @IsString()
    @IsNotEmpty()
    licenseNumber: string;

    @IsInt()
    @Min(1900)
    @Max(new Date().getFullYear())
    @IsNotEmpty()
    foundedYear: number;

    @IsInt()
    @Min(1)
    @Max(1000)
    @IsNotEmpty()
    capacity: number;

    @IsString()
    @IsNotEmpty()
    address: string;

    @IsString()
    @IsNotEmpty()
    contactName: string;

    @IsString()
    @Matches(/^[1-9][0-9]{8}$/, { message: 'Phone number must be exactly 9 digits and not start with 0' })
    @IsNotEmpty()
    phone: string;

    @IsEmail()
    @IsNotEmpty()
    email: string;

    @IsArray()
    @IsString({ each: true })
    @IsOptional()
    specialties: string[];

    @IsString()
    @IsOptional()
    message?: string;
}
