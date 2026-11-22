import { Transform } from 'class-transformer';
import { IsEmail, IsNotEmpty, IsOptional } from 'class-validator';
import {
  IsAlgerianPhoneNumber,
  NormalizeAlgerianPhone,
} from 'src/common/validators/is-algerian-phone-number.validator';

/** POST /patient/:patientId/create-account */
export class CreatePatientAccountDto {
  @IsNotEmpty()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  phoneNumber: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : value?.trim?.() ?? value))
  @IsEmail()
  email?: string;
}
