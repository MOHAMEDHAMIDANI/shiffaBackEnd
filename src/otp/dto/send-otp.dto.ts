import { IsString, IsNotEmpty } from 'class-validator';
import { IsAlgerianPhoneNumber } from 'src/common/validators/is-algerian-phone-number.validator';

export class SendOtpDto {
  @IsString()
  @IsNotEmpty()
  @IsAlgerianPhoneNumber()
  phoneNumber: string;
} 