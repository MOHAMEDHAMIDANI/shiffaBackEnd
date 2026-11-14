import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MinLength,
  ValidateIf,
} from 'class-validator';

/**
 * VerifyOtpDto — resolves the user via either email (signup flow) or
 * challengeId (login-initiated OTP flow where the real email is stored
 * server-side to avoid returning it in masked form to the client).
 *
 * Signup flow:  send { email, otp }
 * Login flow:   send { challengeId, otp, staySignedIn }
 *
 * At least one of email / challengeId must be present (validated in the service).
 */
export class VerifyOtpDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsUUID()
  challengeId?: string;

  @IsString()
  @IsNotEmpty()
  otp: string;

  /**
   * Carry the staySignedIn preference from the login step through the OTP
   * verification step, so issueTokens() can set the correct refresh-token TTL.
   */
  @IsOptional()
  @IsBoolean()
  staySignedIn?: boolean;
}
