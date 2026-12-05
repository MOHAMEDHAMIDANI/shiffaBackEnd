import {
  IsString,
  IsEnum,
  IsOptional,
  IsUUID,
  IsArray,
  IsNumber,
  IsEmail,
  ValidateIf,
  IsBoolean,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  staff_role_type,
  staff_permission,
  employment_type,
} from 'src/common/enum/all.enum';
import {
  IsAlgerianPhoneNumber,
  NormalizeAlgerianPhone,
} from 'src/common/validators/is-algerian-phone-number.validator';

export class CreateClinicStaffDto {
  @ApiProperty({ description: 'The clinic ID where the staff will work' })
  @IsUUID()
  clinicId: string;

  @ApiPropertyOptional({
    description:
      'Primary branch ID (legacy). Use branchIds for multi-branch assignment.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    description:
      'Branches this staff can work in. Empty with allBranches=true = clinic-wide.',
    isArray: true,
  })
  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  branchIds?: string[];

  @ApiPropertyOptional({
    description: 'When true, staff can access all branches in the clinic',
  })
  @IsOptional()
  @IsBoolean()
  allBranches?: boolean;

  @ApiPropertyOptional({
    description: 'The ID of the custom ClinicRole (if role is OTHER)',
  })
  @IsOptional()
  @IsUUID()
  customRoleId?: string;

  @ApiProperty({
    description: 'First name of the staff member (used if user does not exist)',
  })
  @IsString()
  firstName: string;

  @ApiProperty({
    description: 'Last name of the staff member (used if user does not exist)',
  })
  @IsString()
  lastName: string;

  @ApiPropertyOptional({
    description: 'Email address of the staff member',
  })
  // Required when there is no phone, and checked whenever it is filled (a wrong email
  // used to be stored when a phone was given, and the invitation could never be claimed)
  @ValidateIf((o) => !o.phoneNumber || (o.email ?? '') !== '')
  @IsEmail({}, { message: 'email must be an email' })
  email?: string;

  @ApiPropertyOptional({
    description: 'Phone number of the staff member',
  })
  @ValidateIf((o) => !o.email || (o.phoneNumber ?? '') !== '')
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  phoneNumber?: string;

  @ApiProperty({ enum: staff_role_type, description: 'Role of the staff' })
  @IsEnum(staff_role_type)
  role: staff_role_type;

  @ApiProperty({
    enum: staff_permission,
    isArray: true,
    description:
      'Granular permissions for the staff (optional if using customRoleId)',
  })
  @IsOptional()
  @IsArray()
  @IsEnum(staff_permission, { each: true })
  permissions?: staff_permission[];

  @ApiPropertyOptional({
    enum: employment_type,
    description: 'Employment type',
    default: employment_type.FULL_TIME,
  })
  @IsOptional()
  @IsEnum(employment_type)
  employmentType?: employment_type;

  @ApiPropertyOptional({ description: 'Base salary' })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === '' || value === undefined) return undefined;
    if (value === null) return null;
    const parsed = Number(value);
    return Number.isNaN(parsed) ? value : parsed;
  })
  @IsNumber()
  baseSalary?: number;

  @ApiPropertyOptional({ description: 'Hourly rate' })
  @IsOptional()
  @Transform(({ value }) => {
    if (value === '' || value === undefined) return undefined;
    if (value === null) return null;
    const parsed = Number(value);
    return Number.isNaN(parsed) ? value : parsed;
  })
  @IsNumber()
  hourlyRate?: number;

  @ApiPropertyOptional({ description: 'Internal staff notes' })
  @IsOptional()
  @IsString()
  notes?: string;
}
