import { IsSpecialtyKey } from 'src/specialty/catalog/is-specialty-key.decorator';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsEmail, IsEnum, IsIn, IsInt, IsNotEmpty, IsNotIn, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import {
  IsAlgerianPhoneNumber,
  NormalizeAlgerianPhone,
} from 'src/common/validators/is-algerian-phone-number.validator';
import {
  clinic_type,
  FacilityType,
  role_type,
  SubscriptionStatus,
} from 'src/common/enum/all.enum';
import { RESERVED_SUBDOMAINS } from 'src/clinic/dto/create-clinic.dto';
import { SubscriptionPaymentMethod } from 'src/subscription/entity/subscription_payment.entity';

export class PersonDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName: string;

  @IsEmail()
  @MaxLength(255)
  email: string;

  @IsNotEmpty()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  phoneNumber: string;
}

export class CreateOwnerDto extends PersonDto {
  @IsIn([
    role_type.CLINIC_OWNER,
    role_type.PHARMACY_OWNER,
    role_type.LAB_OWNER,
    role_type.RADIOLOGY_OWNER,
    role_type.HOSPITAL_OWNER,
  ])
  role: role_type;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  businessLicense?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  maxClinics?: number;
}

export class UpdateOwnerDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  maxClinics?: number;
}

export class CreateAdminDto extends PersonDto {
  @IsIn([role_type.ADMIN, role_type.SUPER_ADMIN])
  role: role_type.ADMIN | role_type.SUPER_ADMIN;
}

export class SetActiveDto {
  @IsBoolean()
  isActive: boolean;
}

export class SetVerifiedDto {
  @IsBoolean()
  verified: boolean;
}

export class FacilityStatusDto {
  @IsIn(['verify', 'unverify', 'suspend', 'reactivate'])
  action: 'verify' | 'unverify' | 'suspend' | 'reactivate';
}

export class UpdateSubscriptionDto {
  @IsOptional()
  @IsUUID()
  planId?: string;

  @IsOptional()
  @IsString()
  endDate?: string | null;

  @IsOptional()
  @IsString()
  trialEndsAt?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(90)
  gracePeriodDays?: number;

  @IsOptional()
  @IsEnum(SubscriptionStatus)
  status?: SubscriptionStatus;
}

export class ApproveFacilityDto {
  @IsOptional()
  @IsEnum(FacilityType)
  facilityType?: FacilityType;

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name: string;

  @IsString()
  @Matches(/^[a-z0-9-]+$/, {
    message:
      'Subdomain can only contain lowercase letters, numbers, and hyphens',
  })
  @IsNotIn(RESERVED_SUBDOMAINS, { message: 'This subdomain is reserved' })
  @MinLength(3)
  @MaxLength(50)
  subdomain: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsEnum(clinic_type)
  type?: clinic_type;

  @IsString()
  @IsNotEmpty()
  address: string;

  @IsOptional()
  @IsString()
  wilaya?: string;

  @IsOptional()
  @IsString()
  commune?: string;

  @Type(() => Number)
  @IsNumber()
  latitude: number;

  @Type(() => Number)
  @IsNumber()
  longitude: number;

  @IsOptional()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  phoneNumber?: string;

  @IsOptional()
  @IsEmail()
  email?: string;
}

export class ApproveSubscriptionDto {
  @IsIn(['TRIAL', 'PAID'])
  mode: 'TRIAL' | 'PAID';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  months?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  amountDZD?: number;

  @IsOptional()
  @IsEnum(SubscriptionPaymentMethod)
  method?: SubscriptionPaymentMethod;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;
}

export class ApproveApplicationDto {
  @ValidateNested()
  @Type(() => PersonDto)
  owner: PersonDto;

  @ValidateNested()
  @Type(() => ApproveFacilityDto)
  facility: ApproveFacilityDto;

  @IsOptional()
  @IsUUID()
  planId?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => ApproveSubscriptionDto)
  subscription?: ApproveSubscriptionDto;

  /** Internal departments to create (clinic / hospital); defaults to the ones in the application. */
  @IsOptional()
  @IsArray()
  @IsIn(['LABORATORY', 'RADIOLOGY', 'PHARMACY'], { each: true })
  departments?: ('LABORATORY' | 'RADIOLOGY' | 'PHARMACY')[];

  /** The owner is also the doctor of this clinic (default: yes for a SOLO plan). */
  @IsOptional()
  @IsBoolean()
  ownerIsDoctor?: boolean;

  @IsOptional()
  @IsSpecialtyKey()
  ownerSpecialization?: string;
}

export class MakeOwnerDoctorDto {
  @IsUUID()
  clinicId: string;

  @IsOptional()
  @IsSpecialtyKey()
  specialization?: string;
}

export class SuspendDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class AnnouncementDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  body: string;

  @IsIn([
    'ALL_USERS',
    'PATIENTS',
    'OWNERS',
    'FACILITY_TEAMS',
    'FACILITY_TYPE',
    'FACILITY',
  ])
  audience:
    | 'ALL_USERS'
    | 'PATIENTS'
    | 'OWNERS'
    | 'FACILITY_TEAMS'
    | 'FACILITY_TYPE'
    | 'FACILITY';

  @IsOptional()
  @IsEnum(FacilityType)
  facilityType?: FacilityType;

  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  link?: string;

  @IsOptional()
  @IsIn(['IN_APP', 'EMAIL'], { each: true })
  channels?: string[];
}
