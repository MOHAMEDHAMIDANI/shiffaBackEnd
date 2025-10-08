import { registerDecorator, ValidationOptions, ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';
import { isValidPhoneNumber, parsePhoneNumberFromString } from 'libphonenumber-js';

@ValidatorConstraint({ async: false })
export class IsAlgerianPhoneNumberConstraint implements ValidatorConstraintInterface {
    validate(phoneNumber: string): boolean {
        try {
            const parsedPhoneNumber = parsePhoneNumberFromString(phoneNumber, 'DZ');
            return parsedPhoneNumber?.isValid() ?? false; // Ensure number is valid for Algeria
        } catch (error) {
            return false;
        }
    }

    defaultMessage(): string {
        return 'Phone number must be a valid Algerian number';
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
