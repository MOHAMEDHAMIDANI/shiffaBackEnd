import { IsSpecialtyKey } from 'src/specialty/catalog/is-specialty-key.decorator';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/** Update basic profile info (no OTP needed) */
export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  firstName?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  lastName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  preferredLanguage?: string;
}

/** Step 1 – request email change (sends OTP to the NEW email) */
export class InitiateEmailChangeDto {
  @IsString()
  @IsNotEmpty()
  @IsEmail()
  newEmail: string;
}

import {
  IsAlgerianPhoneNumber,
  NormalizeAlgerianPhone,
} from 'src/common/validators/is-algerian-phone-number.validator';

/** Step 1 – request phone change (sends OTP to the NEW phone – placeholder) */
export class InitiatePhoneChangeDto {
  @IsString()
  @IsNotEmpty()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  newPhone: string;
}

/** Step 2 – verify OTP that was sent to the new email / phone */
export class VerifyContactChangeDto {
  @IsString()
  @IsNotEmpty()
  otp: string;
}

/** Update doctor-specific profile fields */
export class UpdateDoctorProfileDto {
  @IsOptional()
  @IsSpecialtyKey()
  specialization?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  subSpecializations?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  languages?: string[];

  @IsOptional()
  @IsString()
  bio?: string;

  @IsOptional()
  @IsString()
  education?: string;

  @IsOptional()
  @IsString()
  certifications?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  yearsOfExperience?: number;

  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;
}

/** Update clinic-owner-specific profile fields */
export class UpdateOwnerProfileDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  businessLicense?: string;
}
