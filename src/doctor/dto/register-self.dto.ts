import { IsSpecialtyKey } from 'src/specialty/catalog/is-specialty-key.decorator';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

export class RegisterSelfAsDoctorDto {
  @IsOptional()
  @IsUUID()
  primaryBranchId?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  branchIds?: string[];

  @IsSpecialtyKey()
  @IsNotEmpty()
  specialization: string;

  @IsArray()
  @IsOptional()
  subSpecializations?: string[];

  @IsArray()
  @IsOptional()
  languages?: string[];

  @IsString()
  @IsOptional()
  bio?: string;

  @IsString()
  @IsOptional()
  education?: string;

  @IsString()
  @IsOptional()
  certifications?: string;

  @IsNumber()
  @IsOptional()
  longitude?: number;

  @IsNumber()
  @IsOptional()
  latitude?: number;

  @IsOptional()
  workingHours?: any;

  @IsInt()
  @IsOptional()
  appointmentDuration?: number;

  @IsOptional()
  consultationFee?: number;

  @IsBoolean()
  @IsOptional()
  isAvailable?: boolean;

  @IsInt()
  @IsOptional()
  yearsOfExperience?: number;

  @IsString()
  @IsOptional()
  profileImageUrl?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  ordreNumber?: string;
}
