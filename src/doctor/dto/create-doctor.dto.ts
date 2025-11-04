import { IsArray, IsBoolean, IsDateString, IsEmail, IsEnum, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { gender_type, role_type } from 'src/common/enum/all.enum';

export class CreateDoctorDto {
    @IsString()
    @IsNotEmpty()
    @MaxLength(200)
    fullName: string;

    @IsEmail()
    @IsNotEmpty()
    email: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(20)
    phoneNumber: string;

    @IsString()
    @IsOptional()
    password?: string;

    @IsString()
    @IsOptional()
    @MaxLength(6)
    otp?: string;

    @IsEnum(role_type)
    @IsOptional()
    role?: role_type;

    @IsBoolean()
    @IsOptional()
    isPhoneVerified?: boolean;

    @IsDateString()
    @IsOptional()
    verificationExpiresAt?: string;

    @IsEnum(gender_type)
    @IsNotEmpty()
    gender: gender_type;

    @IsDateString()
    @IsOptional()
    dateOfBirth?: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    specialization: string;

    @IsArray()
    @IsOptional()
    subSpecializations?: string[];

    @IsArray()
    @IsOptional()
    languages?: string[];

    @IsNumber()
    @IsOptional()
    rating?: number;

    @IsInt()
    @IsOptional()
    @Min(0)
    ratingCount?: number;

    @IsBoolean()
    @IsOptional()
    isPremium?: boolean;

    @IsBoolean()
    @IsOptional()
    isVerified?: boolean;

    @IsDateString()
    @IsOptional()
    verifiedAt?: string;

    @IsString()
    @IsOptional()
    bio?: string;

    @IsString()
    @IsOptional()
    education?: string;

    @IsString()
    @IsOptional()
    certifications?: string;

    @IsNumber()
    @IsOptional()
    longitude?: number;

    @IsNumber()
    @IsOptional()
    latitude?: number;

    @IsOptional()
    workingHours?: any;

    @IsInt()
    @IsOptional()
    appointmentDuration?: number;

    @IsOptional()
    consultationFee?: number;

    @IsBoolean()
    @IsOptional()
    isAvailable?: boolean;

    @IsUUID()
    @IsOptional()
    primaryClinicId?: string;

    @IsInt()
    @IsOptional()
    yearsOfExperience?: number;

    @IsString()
    @IsOptional()
    profileImageUrl?: string;
}


