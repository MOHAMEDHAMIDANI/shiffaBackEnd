import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DatabaseException,
  InvalidOTPException,
  OTPExpiredException,
  UserNotFoundException,
} from 'src/common/exceptions/custom.exceptions';
import { customAlphabet } from 'nanoid';
import * as bcrypt from 'bcrypt';
import { UserEntity } from 'src/user/entity/user.entity';
import { UserRepository } from 'src/user/user.repository';
import { SendOtpDto } from './dto/send-otp.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { Response } from 'express';
//TODO add twilio to send otp to user's phone number
//TODO ann notifications service to handle sending otp via sms or in the app notification
@Injectable()
export class OtpService {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly configService: ConfigService,
  ) {}
  private readonly logger = new Logger(OtpService.name);

  // ==================== Generic EmailJS sender ====================

  private async sendEmailJS(
    templateId: string,
    templateParams: Record<string, string>,
  ): Promise<void> {
    const serviceId = this.configService.get<string>('EMAILJS_SERVICE_ID');
    const publicKey = this.configService.get<string>('EMAILJS_PUBLIC_KEY');
    const privateKey = this.configService.get<string>('EMAILJS_PRIVATE_KEY');

    if (!serviceId || !templateId || !publicKey || !privateKey) {
      this.logger.warn(
        'EmailJS configuration incomplete — skipping email send',
      );
      return;
    }

    const payload = {
      service_id: serviceId,
      template_id: templateId,
      user_id: publicKey,
      accessToken: privateKey,
      template_params: templateParams,
    };

    try {
      const response = await fetch(
        'https://api.emailjs.com/api/v1.0/email/send',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );

      if (!response.ok) {
        const errorText = await response.text();
        this.logger.error(`EmailJS send failed: ${response.status} ${errorText}`);
        // Fallback for dev: don't crash the whole process
        this.logger.warn('Email sending failed, but continuing for development convenience.');
      }
    } catch (error) {
      this.logger.error('Network error while calling EmailJS:', error.message);
      this.logger.warn('NOTE: Check your internet connection or EmailJS credentials.');
      this.logger.warn('DEVELOPMENT FALLBACK: Read the OTP from the console log above.');
    }
  }

  // ==================== Invitation Email ====================

  /**
   * Send a staff invitation email with a link to claim the account.
   * Uses EMAILJS_INVITATION_TEMPLATE_ID template.
   * Template variables: to_name, email, invitation_link, clinic_name, expires_in
   */
  async sendInvitationEmail(
    email: string,
    toName: string,
    invitationToken: string,
    clinicName?: string,
  ): Promise<void> {
    const templateId = this.configService.get<string>(
      'EMAILJS_INVITATION_TEMPLATE_ID',
    );
    if (!templateId) {
      this.logger.warn(
        'EMAILJS_INVITATION_TEMPLATE_ID not configured — invitation email NOT sent. ' +
          `Token for ${email}: ${invitationToken}`,
      );
      return;
    }

    const frontendUrl =
      this.configService.get<string>('FRONTEND_URL') ||
      this.configService.get<string>('CORS_ORIGIN') ||
      'http://localhost:3001';

    const invitationLink = `${frontendUrl}/claim-invitation?token=${invitationToken}`;

    this.logger.log(`Sending invitation email to ${email}`);

    await this.sendEmailJS(templateId, {
      to_name: toName,
      email,
      invitation_link: invitationLink,
      clinic_name: clinicName || 'Shiffa Clinic',
      expires_in: '7 jours',
    });

    this.logger.log(`Invitation email sent successfully to ${email}`);
  }
  async generateOtp(phoneNumber?: number): Promise<string> {
    const otpGenerator = customAlphabet('0123456789', 6);
    return otpGenerator();
  }
  async sendEmailOtp(
    email: string,
    otp: string,
    toName: string,
    expirationTime: Date,
  ): Promise<void> {
    const templateId = this.configService.get<string>('EMAILJS_TEMPLATE_ID');
    if (!templateId) {
      throw new BadRequestException('EMAILJS_TEMPLATE_ID is not configured.');
    }

    const formattedTime = expirationTime.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });

    await this.sendEmailJS(templateId, {
      to_name: toName,
      email,
      otp,
      time: formattedTime,
    });
  }

  async regenerateOtp(regenerateOtpDto: SendOtpDto): Promise<string> {
    const { email } = regenerateOtpDto;
    this.logger.log(`Regenerating OTP for email: ${email}`);
    try {
      const user = await this.userRepository.findOneByEmail(email);
      if (!user) throw new UserNotFoundException();
      const otp = await this.generateOtp();
      this.logger.log(`Generated OTP: ${otp} for email: ${email}`);
      const hashedOtp = await bcrypt.hash(otp, 10);
      user.otp = hashedOtp;
      const expirationTime = new Date(Date.now() + 15 * 60 * 1000);
      user.verificationExpiresAt = expirationTime;
      await this.userRepository.save(user);
      const userName = user.firstName || user.lastName || 'User';
      await this.sendEmailOtp(email, otp, userName, expirationTime);
      this.logger.log(`OTP regenerated for ${email}: ${otp}`);
      return 'A new OTP has been sent to your email.';
    } catch (error) {
      if (
        error instanceof UserNotFoundException ||
        error instanceof UnauthorizedException
      ) {
        throw error;
      }
      this.logger.error('Failed to regenerate OTP', error);
      throw new DatabaseException('Failed to regenerate OTP');
    }
  }

  async VerifyOtp(
    VerifyOtpDto: VerifyOtpDto,
    res: Response,
  ): Promise<{ msg: string }> {
    const { email, otp } = VerifyOtpDto;
    try {
      const user = await this.userRepository.findOneByEmail(email);
      if (!user) throw new UserNotFoundException();
      if (user.verificationExpiresAt < new Date()) {
        throw new OTPExpiredException();
      }
      const isValidOtp = await bcrypt.compare(otp, user.otp);
      if (!isValidOtp) {
        throw new InvalidOTPException();
      }
      user.isEmailVerified = true;
      user.otp = null;
      user.verificationExpiresAt = null;
      await this.userRepository.save(user);
      return { msg: 'Email verified and logged in successfully.' };
    } catch (error) {
      if (
        error instanceof UserNotFoundException ||
        error instanceof OTPExpiredException ||
        error instanceof InvalidOTPException
      ) {
        throw error;
      }
      this.logger.error('OTP verification failed', error);
      throw new DatabaseException('OTP verification process failed');
    }
  }
}
