import {
  IsArray,
  IsBoolean,
  Matches,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { department_type } from 'src/common/enum/all.enum';
import { service_member_role } from '../entity/service_member.entity';

/** Lab / pharmacy / radiology are internal facilities, never clinical services. */
export const TECHNICAL_DEPARTMENT_TYPES: department_type[] = [
  department_type.LABORATORY,
  department_type.PHARMACY,
  department_type.RADIOLOGY,
];

export const WEEK_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const CLINICAL_SERVICE_TYPES = Object.values(department_type).filter(
  (t) => !TECHNICAL_DEPARTMENT_TYPES.includes(t),
);

export class CreateHospitalServiceDto {
  @IsUUID()
  clinicId: string;

  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @IsIn(CLINICAL_SERVICE_TYPES)
  type: department_type;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  specialty?: string;

  /** Ticket hours; empty = the branch hours. Days like "sunday". */
  @IsOptional()
  @IsArray()
  @IsIn(WEEK_DAYS, { each: true })
  openDays?: string[] | null;

  @IsOptional()
  @Matches(HHMM)
  openingTime?: string | null;

  @IsOptional()
  @Matches(HHMM)
  closingTime?: string | null;
}

export class UpdateHospitalServiceDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsIn(CLINICAL_SERVICE_TYPES)
  type?: department_type;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  specialty?: string;

  /** Ticket hours; empty = the branch hours. Days like "sunday". */
  @IsOptional()
  @IsArray()
  @IsIn(WEEK_DAYS, { each: true })
  openDays?: string[] | null;

  @IsOptional()
  @Matches(HHMM)
  openingTime?: string | null;

  @IsOptional()
  @Matches(HHMM)
  closingTime?: string | null;
}

export class AddServiceMemberDto {
  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @IsOptional()
  @IsUUID()
  staffId?: string;

  @IsEnum(service_member_role)
  role: service_member_role;
}

export class UpdateServiceMemberDto {
  @IsOptional()
  @IsEnum(service_member_role)
  role?: service_member_role;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
