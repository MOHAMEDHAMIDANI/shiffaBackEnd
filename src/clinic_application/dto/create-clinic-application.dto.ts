import { IsEmail, IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { IsAlgerianPhoneNumber } from 'src/common/validators/is-algerian-phone-number.validator';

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

  @IsString()
  @IsAlgerianPhoneNumber()
  @IsNotEmpty()
  phone: string;

  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsOptional()
  message?: string;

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
