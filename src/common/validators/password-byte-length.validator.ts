import { registerDecorator, ValidationOptions, ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';

/**
 * Validates that a string does not exceed `max` UTF-8 bytes.
 *
 * @MaxLength(72) counts characters, but bcrypt truncates at 72 BYTES.
 * Arabic/CJK characters take 2–3 bytes each in UTF-8, so a 40-char Arabic
 * password already overflows bcrypt's limit. This validator is byte-safe.
 *
 * Usage:
 *   @IsMaxByteLength(72)
 *   password: string;
 */
@ValidatorConstraint({ name: 'isMaxByteLength', async: false })
export class IsMaxByteLengthConstraint implements ValidatorConstraintInterface {
  constructor(private readonly max: number) {}

  validate(value: any): boolean {
    if (typeof value !== 'string') return false;
    return Buffer.byteLength(value, 'utf8') <= this.max;
  }

  defaultMessage(): string {
    return `Value must not exceed ${this.max} bytes in UTF-8 encoding`;
  }
}

export function IsMaxByteLength(max: number, validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isMaxByteLength',
      target: (object as any).constructor,
      propertyName,
      options: {
        message: `Password must not exceed ${max} bytes (special characters count as multiple bytes)`,
        ...validationOptions,
      },
      validator: {
        validate(value: any): boolean {
          if (typeof value !== 'string') return false;
          return Buffer.byteLength(value, 'utf8') <= max;
        },
      },
    });
  };
}
