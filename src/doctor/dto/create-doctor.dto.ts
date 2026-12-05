import { IsSpecialtyKey } from 'src/specialty/catalog/is-specialty-key.decorator';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { createUserDto } from 'src/auth/dto/auth.dto';
import { gender_type, role_type } from 'src/common/enum/all.enum';

export class CreateDoctorDto {
  @IsOptional()
  @IsUUID()
  primaryBranchId?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  branchIds?: string[];
  @IsNotEmpty()
  user: createUserDto;

  @IsSpecialtyKey()
  @IsNotEmpty()
  specialization: string;

  @IsArray()
  @IsOptional()
  subSpecializations?: string[];

  @IsArray()
  @IsOptional()
  languages?: string[];

  @IsNumber()
  @IsOptional()
  rating?: number;

  @IsInt()
  @IsOptional()
  @Min(0)
  ratingCount?: number;

  @IsBoolean()
  @IsOptional()
  isPremium?: boolean;

  @IsBoolean()
  @IsOptional()
  isVerified?: boolean;

  @IsDateString()
  @IsOptional()
  verifiedAt?: string;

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
