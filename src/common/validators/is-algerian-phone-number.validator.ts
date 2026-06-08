import {
  registerDecorator,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';
import { Transform } from 'class-transformer';
import {
  normalizeAlgerianPhone,
  isValidAlgerianPhone,
} from '../utils/phone.util';

/**
 * Validates that the value is a valid Algerian phone number.
 * Expects the value to already be in E.164 format (+213XXXXXXXXX)
 * after the @NormalizeAlgerianPhone() transform has run.
 */
@ValidatorConstraint({ async: false })
export class IsAlgerianPhoneNumberConstraint
  implements ValidatorConstraintInterface
{
  validate(phoneNumber: string): boolean {
    return isValidAlgerianPhone(phoneNumber);
  }

  defaultMessage(): string {
    return 'Phone number must be a valid Algerian number (e.g. +213551234567)';
  }
}

export function IsAlgerianPhoneNumber(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      constraints: [],
      validator: IsAlgerianPhoneNumberConstraint,
    });
  };
}

/**
 * class-transformer decorator that normalizes any Algerian phone
 * variant (0XX, 213XX, +213XX) into E.164 format: +213XXXXXXXXX.
 *
 * Place BEFORE @IsAlgerianPhoneNumber() so validation sees the
 * canonical value.
 */
export function NormalizeAlgerianPhone() {
  return Transform(({ value }) => {
    if (value === undefined || value === null) return value;
    // Treat empty string as "not provided" so @IsOptional sees it as missing
    if (value === '') return undefined;
    return normalizeAlgerianPhone(String(value)) ?? value;
  });
}
