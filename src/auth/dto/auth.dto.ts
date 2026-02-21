import {
  IsEmail,
  IsEnum,
  isEnum,
  isNotEmpty,
  IsNotEmpty,
  IsOptional,
  IsString,
  isString,
} from 'class-validator';
import { role_type } from 'src/common/enum/all.enum';
import { IsAlgerianPhoneNumber } from 'src/common/validators/is-algerian-phone-number.validator';

export class signUpDto {
  @IsNotEmpty()
  firstName: string;
  @IsNotEmpty()
  lastName: string;
  @IsNotEmpty()
  @IsAlgerianPhoneNumber()
  phoneNumber: string;
  @IsNotEmpty()
  @IsEmail()
  email: string;
}
export class LoginUserDto {
  @IsNotEmpty()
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
