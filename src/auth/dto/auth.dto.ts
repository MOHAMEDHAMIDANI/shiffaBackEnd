import {
  Equals,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  isEnum,
  isNotEmpty,
  IsNotEmpty,
  IsOptional,
  IsString,
  isString,
} from 'class-validator';
import { blood_type, role_type } from 'src/common/enum/all.enum';
import { normalizeAlgerianPhone } from 'src/common/utils/phone.util';
import {
  IsAlgerianPhoneNumber,
  NormalizeAlgerianPhone,
} from 'src/common/validators/is-algerian-phone-number.validator';

export class signUpDto {
  @IsNotEmpty()
  firstName: string;
  @IsNotEmpty()
  lastName: string;
  @IsNotEmpty()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  phoneNumber: string;
  @IsNotEmpty()
  @IsEmail()
  email: string;

  @IsOptional()
  @IsEnum(blood_type)
  bloodType?: blood_type;

  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @IsBoolean()
  @Equals(true, { message: 'You must accept the terms and conditions' })
  termsAccepted: boolean;
}
export class LoginUserDto {
  @IsNotEmpty()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  readonly phoneNumber: string;
  @IsNotEmpty()
  @IsString()
  readonly firstName: string;
  @IsNotEmpty()
  @IsString()
  readonly lastName: string;
}
export class createUserDto {
  @IsOptional()
  @IsEmail()
  email?: string;
  @IsOptional()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  phoneNumber?: string;
  @IsNotEmpty()
  @IsString()
  firstName: string;
  @IsNotEmpty()
  @IsString()
  lastName: string;
  @IsOptional()
  @IsString()
  otp?: string;
  @IsNotEmpty()
  @IsEnum(role_type)
  role: role_type;
  @IsOptional()
  @IsString()
  isActive?: boolean;
  @IsOptional()
  @IsString()
  invitationToken?: string;
  @IsOptional()
  invitationExpiresAt?: Date;
}
