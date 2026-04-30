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
import { IsAlgerianPhoneNumber } from 'src/common/validators/is-algerian-phone-number.validator';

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
    @IsAlgerianPhoneNumber()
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
