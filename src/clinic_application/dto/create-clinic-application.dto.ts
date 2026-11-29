import { Transform } from 'class-transformer';
import { IsEmail, IsLatitude, IsLongitude, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { IsAlgerianPhoneNumber, NormalizeAlgerianPhone } from 'src/common/validators/is-algerian-phone-number.validator';

export class CreateClinicApplicationDto {
  @IsString()
  @IsNotEmpty()
  clinicName: string;

  @IsString()
  @IsNotEmpty()
  licenseNumber: string;

  @IsString()
  @IsNotEmpty()
  address: string;

  /** Facility phone and e-mail are optional: the owner's contact is the one that matters. */
  @IsOptional()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  phone?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : value))
  @IsEmail()
  email?: string;

  @IsString()
  @IsOptional()
  message?: string;

  // ── The person who will own the account (lets the admin approve in one click) ──
  // Required: approval creates this person's account (sign-in codes go to the e-mail).
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  ownerFirstName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  ownerLastName: string;

  /** Optional only for older clients: falls back to the facility phone, else refused. */
  @IsOptional()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  ownerPhone?: string;

  /** Optional only for older clients: falls back to the facility e-mail, else refused. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : value))
  @IsEmail()
  ownerEmail?: string;

  // ── Where the facility is (the site's map pin / the app's position) ──
  @IsOptional()
  @IsString()
  @MaxLength(60)
  wilaya?: string;

  @IsOptional()
  @IsLatitude()
  latitude?: number;

  @IsOptional()
  @IsLongitude()
  longitude?: number;

  @IsString()
  @IsOptional()
  subscriptionDuration?: string;

  @IsOptional()
  doctorsCount?: number;

  @IsOptional()
  branchesCount?: number;

  @IsOptional()
  selectedAddons?: string[];

  @IsOptional()
  monthlyPrice?: number;

  @IsOptional()
  totalPrice?: number;

  @IsOptional()
  subscription?: {
    /** All-inclusive plan of this facility type (CLINIC, HOSPITAL, RADIOLOGY, PHARMACY, LABORATORY) */
    facilityType?: string;
    extraBranches?: number;
    extraDepartments?: number;
    /** Internal departments added to a clinic or hospital (monthlyPrice null = on quote) */
    departments?: { type: string; monthlyPrice: number | null }[];
    duration?: any;
    /** Number of doctor accounts the facility needs */
    doctors?: number;
    /** Number of staff accounts the facility needs */
    staff?: number;
    branches?: number;
    addons?: any[];
    monthlyPrice?: number;
    totalForPeriod?: number;
    totalPrice?: number;
  };
}
