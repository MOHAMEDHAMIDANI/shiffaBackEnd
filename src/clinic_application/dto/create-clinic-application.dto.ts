import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
} from 'class-validator';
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
    duration?: any;
    doctors?: number;
    branches?: number;
    addons?: any[];
    monthlyPrice?: number;
    totalForPeriod?: number;
    totalPrice?: number;
  };
}
