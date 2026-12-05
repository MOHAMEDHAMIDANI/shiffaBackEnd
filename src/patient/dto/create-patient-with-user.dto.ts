import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { blood_type, gender_type } from 'src/common/enum/all.enum';
import {
  IsAlgerianPhoneNumber,
  NormalizeAlgerianPhone,
} from 'src/common/validators/is-algerian-phone-number.validator';

/**
 * Nested DTO for user information when creating a patient + user together
 */
export class CreateUserInfoDto {
  @IsNotEmpty()
  @IsString()
  firstName: string;

  @IsNotEmpty()
  @IsString()
  lastName: string;

  @IsNotEmpty()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  phoneNumber: string;

  // Empty string from forms means "no email" (was a 400 before).
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : value))
  @IsEmail()
  email?: string;
}

/**
 * DTO for creating both a user and a patient record simultaneously by a clinic.
 *
 * This allows a clinic to register a new user + patient in a single request,
 * linking the patient record to both the new user and the clinic.
 */
export class CreatePatientWithUserDto {
  @IsUUID()
  @IsNotEmpty()
  clinicId: string;

  /** The branch the patient is registered at (must belong to clinicId). */
  @IsUUID()
  @IsOptional()
  branchId?: string;

  @ValidateNested()
  @Type(() => CreateUserInfoDto)
  @IsNotEmpty()
  user: CreateUserInfoDto;

  // --- Patient medical fields (all optional) ---

  @IsDateString()
  @IsOptional()
  dateOfBirth?: string;

  @IsEnum(gender_type)
  @IsOptional()
  gender?: gender_type;

  @IsEnum(blood_type)
  @IsOptional()
  bloodType?: blood_type;

  @IsNumber()
  @IsOptional()
  height?: number;

  @IsNumber()
  @IsOptional()
  weight?: number;

  @IsArray()
  @IsOptional()
  allergies?: string[];

  @IsArray()
  @IsOptional()
  chronicConditions?: string[];

  @IsNumber()
  @IsOptional()
  longitude?: number;

  @IsNumber()
  @IsOptional()
  latitude?: number;

  @IsString()
  @IsOptional()
  address?: string;

  @IsString()
  @IsOptional()
  emergencyContactName?: string;

  @IsOptional()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  emergencyContactPhone?: string;

  @IsString()
  @IsOptional()
  emergencyContactRelation?: string;

  @IsBoolean()
  @IsOptional()
  documentConsent?: boolean;

  @IsUUID()
  @IsOptional()
  doctorId?: string;
}
