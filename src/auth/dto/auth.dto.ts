import {
  Equals,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { blood_type, role_type } from 'src/common/enum/all.enum';
import {
  IsAlgerianPhoneNumber,
  NormalizeAlgerianPhone,
} from 'src/common/validators/is-algerian-phone-number.validator';
import { IsMaxByteLength } from 'src/common/validators/password-byte-length.validator';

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

  /**
   * Required password set at signup. Must be 8–72 bytes (byte-safe for Arabic).
   * confirmPassword is validated client-side only; not sent to the server.
   */
  @IsNotEmpty({ message: 'Password is required' })
  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters' })
  @IsMaxByteLength(72)
  password: string;
}

/**
 * DTO used by admin-only endpoints that create owner/admin accounts.
 * Password is optional here because admin-created users set their password
 * later via the set-password flow.
 */
export class AdminSignUpDto {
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
  @ValidateIf((o) => (o.method ?? 'otp') === 'otp' || (!o.email && o.phoneNumber))
  @IsNotEmpty({ message: 'Numéro de téléphone ou e-mail requis' })
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  readonly phoneNumber?: string;

  @ValidateIf((o) => o.method === 'password' && (!o.phoneNumber || o.email))
  @IsNotEmpty({ message: 'Adresse e-mail requise' })
  @IsEmail()
  readonly email?: string;

  /**
   * Required for method='otp', accepted for method='password'.
   */
  @ValidateIf((o) => (o.method ?? 'otp') === 'otp')
  @IsNotEmpty()
  @IsString()
  readonly firstName?: string;

  @ValidateIf((o) => (o.method ?? 'otp') === 'otp')
  @IsNotEmpty()
  @IsString()
  readonly lastName?: string;

  /**
   * Login method. Defaults to 'otp' for backward compatibility.
   * @IsIn is used instead of @IsEnum([...]) — more reliable with plain arrays.
   */
  @IsOptional()
  @IsIn(['password', 'otp'])
  method?: 'password' | 'otp';

  /**
   * Required when method='password'. Byte-safe limit prevents bcrypt truncation.
   */
  @ValidateIf((o) => o.method === 'password')
  @IsNotEmpty()
  @IsString()
  @IsMaxByteLength(72)
  password?: string;

  /**
   * Request a 30-day refresh token. Persisted as a JWT claim and carried
   * through token rotation and selectContext.
   */
  @IsOptional()
  @IsBoolean()
  staySignedIn?: boolean;
}

/**
 * SetPasswordDto — used by POST /auth/set-password.
 * currentPassword: required when changing an existing password without a
 *   recent OTP login (otpVerifiedAt claim absent/expired).
 * newPassword: always required.
 * confirmPassword is validated client-side — not sent to the server.
 */
export class SetPasswordDto {
  @IsOptional()
  @IsString()
  @IsMaxByteLength(72)
  currentPassword?: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(8)
  @IsMaxByteLength(72)
  newPassword: string;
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
  @IsOptional()
  @IsString()
  password?: string;
  @IsOptional()
  passwordSetAt?: Date;
}

export class RestoreAccountDto {
  @IsNotEmpty()
  @IsEmail()
  email: string;

  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;
}

export class VerifyRestoreOtpDto {
  @IsNotEmpty()
  @IsEmail()
  email: string;

  @IsNotEmpty()
  @IsString()
  otp: string;
}

export class FindEmailDto {
  @IsNotEmpty()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  readonly phoneNumber: string;

  @IsOptional()
  @IsString()
  readonly firstName?: string;

  @IsOptional()
  @IsString()
  readonly lastName?: string;
}

export class FindPhoneDto {
  @IsNotEmpty()
  @IsEmail()
  readonly email: string;

  @IsOptional()
  @IsString()
  readonly firstName?: string;

  @IsOptional()
  @IsString()
  readonly lastName?: string;
}

export class RecoverEmailRequestDto {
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

export class RecoverEmailConfirmDto {
  @IsNotEmpty()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  readonly phoneNumber: string;

  @IsNotEmpty()
  @IsString()
  readonly otp: string;

  @IsNotEmpty()
  @IsEmail()
  readonly newEmail: string;
}

export class RecoverPhoneRequestDto {
  @IsNotEmpty()
  @IsEmail()
  readonly email: string;

  @IsNotEmpty()
  @IsString()
  readonly firstName: string;

  @IsNotEmpty()
  @IsString()
  readonly lastName: string;
}

export class RecoverPhoneConfirmDto {
  @IsNotEmpty()
  @IsEmail()
  readonly email: string;

  @IsNotEmpty()
  @IsString()
  readonly otp: string;

  @IsNotEmpty()
  @NormalizeAlgerianPhone()
  @IsAlgerianPhoneNumber()
  readonly newPhoneNumber: string;
}

export class ResetPasswordRequestDto {
  @IsNotEmpty()
  @IsString()
  readonly identifier: string;

  @IsNotEmpty()
  @IsIn(['email', 'phone'])
  readonly channel: 'email' | 'phone';

  @IsNotEmpty()
  @IsString()
  readonly firstName: string;

  @IsNotEmpty()
  @IsString()
  readonly lastName: string;
}

export class ResetPasswordConfirmDto {
  @IsNotEmpty()
  @IsString()
  readonly identifier: string;

  @IsNotEmpty()
  @IsIn(['email', 'phone'])
  readonly channel: 'email' | 'phone';

  @IsNotEmpty()
  @IsString()
  readonly otp: string;

  @IsNotEmpty()
  @IsString()
  @MinLength(8)
  @IsMaxByteLength(72)
  readonly newPassword: string;
}


/** POST /auth/reauth/verify — the code sent by /auth/reauth/request-otp. */
export class ReauthVerifyDto {
  @IsNotEmpty()
  @IsString()
  readonly otp: string;
}
