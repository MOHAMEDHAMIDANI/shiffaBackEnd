import { IsNotEmpty, IsString, IsOptional, IsEmail } from 'class-validator';
import {
  IsAlgerianPhoneNumber,
  NormalizeAlgerianPhone,
} from 'src/common/validators/is-algerian-phone-number.validator';

export class ClaimInvitationDto {
  @IsNotEmpty()
  @IsString()
  token: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  phoneNumber?: string;

  @IsOptional()
  @IsEmail()
  email?: string;
}
