import { IsString, IsNumber, IsBoolean, IsOptional, IsArray, MinLength, MaxLength, Min, Max, IsEmail, Matches, IsIn, IsObject } from 'class-validator';
import {
  IsAlgerianPhoneNumber,
  NormalizeAlgerianPhone,
} from 'src/common/validators/is-algerian-phone-number.validator';
import { ArrayMaxSize, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class BranchPhoneDto {
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  number: string;

  @IsString()
  @MaxLength(40)
  label: string;

  @IsBoolean()
  isPrimary: boolean;

  @IsOptional()
  @IsBoolean()
  whatsapp?: boolean;
}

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
  latitude: number;

  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude: number;

  @IsOptional()
  @ValidateIf((e) => e.phoneNumber !== '')
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  phoneNumber?: string;

  /** Several numbers; the main one also becomes phoneNumber. Max 6. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @ValidateNested({ each: true })
  @Type(() => BranchPhoneDto)
  phones?: BranchPhoneDto[];

  @IsOptional()
  @ValidateIf((e) => e.email !== '')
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

  @IsOptional()
  @IsArray()
  services?: any[];

  @IsOptional()
  @IsArray()
  faqs?: any[];

  @IsOptional()
  appointmentPreferences?: any;

  /** PER_DOCTOR (each doctor his own queue + book) or SHARED (one for the branch). */
  @IsOptional()
  @IsIn(['PER_DOCTOR', 'SHARED'])
  schedulingMode?: 'PER_DOCTOR' | 'SHARED';

  /** Queue options (max size, online join, auto-call, display). */
  @IsOptional()
  @IsObject()
  branchQueueSettings?: any;
}
