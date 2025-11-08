import {
    IsString, IsNumber, IsBoolean, IsOptional, IsArray,
    MinLength, MaxLength, Min, Max, IsEmail, Matches
} from 'class-validator';

export class CreateBranchDto {
    @IsString()
    @MinLength(5)
    @MaxLength(255)
    address: string;

    @IsOptional()
    @IsString()
    @MaxLength(100)
    wilaya?: string;

    @IsOptional()
    @IsString()
    @MaxLength(100)
    commune?: string;

    @IsNumber()
    @Min(-90)
    @Max(90)
    latitude: number;

    @IsNumber()
    @Min(-180)
    @Max(180)
    longitude: number;

    @IsOptional()
    @IsString()
    @Matches(/^[\+]?[0-9\s\-\(\)]{10,20}$/)
    phoneNumber?: string;

    @IsOptional()
    @IsEmail()
    @MaxLength(255)
    email?: string;

    @IsOptional()
    @IsBoolean()
    isActive?: boolean = true;

    @IsOptional()
    @IsBoolean()
    isMainBranch?: boolean = false;

    @IsOptional()
    openDays?: any;

    @IsOptional()
    @IsString()
    appointmentDuration?: string = '30 minutes';

    @IsOptional()
    @IsString()
    @Matches(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/)
    openingTime?: string = '08:00';

    @IsOptional()
    @IsString()
    @Matches(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/)
    closingTime?: string = '17:00';

    @IsOptional()
    @IsBoolean()
    onlineBookingEnabled?: boolean = true;

    @IsOptional()
    @IsArray()
    @IsString({ each: true })
    acceptedInsurance?: string[];
}