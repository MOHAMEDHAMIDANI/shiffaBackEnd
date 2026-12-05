import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { blood_type, gender_type } from 'src/common/enum/all.enum';
import {
  IsAlgerianPhoneNumber,
  NormalizeAlgerianPhone,
} from 'src/common/validators/is-algerian-phone-number.validator';

/**
 * DTO for creating a clinic-specific patient record
 * This is used when a clinic wants to create a temporary patient record
 * that is not yet linked to a user account
 */
export class CreateClinicPatientDto {
  @IsUUID()
  @IsNotEmpty()
  clinicId: string;

  /** The branch the patient is registered at (must belong to clinicId). */
  @IsUUID()
  @IsOptional()
  branchId?: string;

  @IsString()
  @IsOptional()
  firstName?: string;

  @IsString()
  @IsOptional()
  lastName?: string;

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

  @IsOptional()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  phoneNumber?: string;

  @IsString()
  @IsOptional()
  civilId?: string;

  @IsBoolean()
  @IsOptional()
  requiresFullRegistration?: boolean;
}
