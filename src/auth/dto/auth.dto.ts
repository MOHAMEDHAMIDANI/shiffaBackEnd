import { isEnum, IsNotEmpty, IsOptional, isPhoneNumber, IsString, isString } from "class-validator";
import { role_type } from "src/common/enum/all.enum";
import { IsAlgerianPhoneNumber } from "src/common/validators/is-algerian-phone-number.validator";

export class signUpDto {
  @IsNotEmpty()
  firstName: string;
  @IsNotEmpty()
  lastName: string;
  @IsNotEmpty()
  @IsAlgerianPhoneNumber()
  PhoneNumber: string;
  @IsOptional()
  email: string;
}
export class LoginUserDto {
  @IsNotEmpty()
  readonly email: string;
  @IsNotEmpty()
  @IsAlgerianPhoneNumber()
  readonly phoneNumber: string;
  @IsNotEmpty()
  readonly password: string;
  @IsNotEmpty()
  @IsString()
  readonly firstName: string;
  @IsNotEmpty()
  @IsString()
  readonly lastName: string;
}
export class createUserDto {
  @IsNotEmpty()
  readonly email: string;
  @IsNotEmpty()
  @IsAlgerianPhoneNumber()
  readonly phoneNumber: string;
  @IsNotEmpty()
  @IsString()
  readonly firstName: string;
  @IsNotEmpty()
  @IsString()
  readonly lastName: string;
  @IsNotEmpty()
  @IsString()
  otp: string;


  role: role_type
}