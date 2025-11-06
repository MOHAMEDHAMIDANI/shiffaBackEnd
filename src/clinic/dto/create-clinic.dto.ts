import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPhoneNumber,
  IsString,
  IsUrl,
  MaxLength,
} from 'class-validator';
import { clinic_type } from 'src/common/enum/all.enum';
import { IsAlgerianPhoneNumber } from 'src/common/validators/is-algerian-phone-number.validator';

export class CreateClinicDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @IsString()
  @IsNotEmpty()
  address: string;

  @IsString()
  @IsNotEmpty()
  @IsAlgerianPhoneNumber()
  phone: string;

  @IsEmail()
  @IsOptional()
  email?: string;

  @IsNotEmpty()
  longitude: number;

  @IsNotEmpty()
  latitude: number;

  @IsString()
  @IsNotEmpty()
  description: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  subdomain: string;

  @IsEnum(clinic_type)
  @IsOptional()
  type?: clinic_type;
}
