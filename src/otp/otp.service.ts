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
import { TEST_USERS_EMAILS } from 'src/common/constants/test-users';
import { Response } from 'express';
import { EmailChannel } from 'src/notification/channels/email.channel';
import { SmsChannel } from 'src/notification/channels/sms.channel';
import { notification_category } from 'src/common/enum/all.enum';
//TODO add twilio to send otp to user's phone number
//TODO ann notifications service to handle sending otp via sms or in the app notification
@Injectable()
export class OtpService {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly configService: ConfigService,
    private readonly emailChannel: EmailChannel,
    private readonly smsChannel: SmsChannel,
  ) {}
  private readonly logger = new Logger(OtpService.name);

  // ==================== Invitation Email ====================

  /**
   * Send a staff invitation email with a link to claim the account.
   */
  async sendInvitationEmail(
    email: string,
    toName: string,
    invitationToken: string,
    clinicName?: string,
  ): Promise<void> {
    const frontendUrl =
      this.configService.get<string>('FRONTEND_URL') ||
      this.configService.get<string>('CORS_ORIGIN') ||
      'http://localhost:3001';

    const invitationLink = `${frontendUrl}/claim-invitation?token=${invitationToken}`;

    this.logger.log(`Sending invitation email to ${email} (in background)`);

    // Fire and forget to avoid blocking
    Promise.resolve().then(async () => {
      try {
        await this.emailChannel.send({
          userId: 'system', // System-level notification
          notificationId: `invit-${invitationToken.slice(0, 8)}`,
          email,
          title: 'Invitation à rejoindre Shiffa',
          message: `Bonjour ${toName}, vous avez été invité à rejoindre la clinique ${clinicName || 'Shiffa Clinic'}.`,
          category: notification_category.GENERAL_ALERT,
          data: {
            to_name: toName,
            invitation_link: invitationLink,
            clinic_name: clinicName || 'Shiffa Clinic',
            expires_in: '7 jours',
          },
        });
        this.logger.log(`Invitation email sent successfully to ${email}`);
      } catch (error) {
        this.logger.error(
          `Failed to send invitation email to ${email}: ${error.message}`,
        );
      }
    });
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
    const formattedTime = expirationTime.toLocaleTimeString('fr-FR', {
      timeZone: 'Africa/Algiers',
      hour: '2-digit',
      minute: '2-digit',
    });

    await this.emailChannel.send({
      userId: 'system',
      notificationId: `otp-email-${Date.now()}`,
      email,
      title: 'Votre code de vérification Shiffa',
      message: `Votre code OTP est : ${otp}. Il expirera à ${formattedTime}.`,
      category: notification_category.SECURITY_ALERT,
      data: {
        to_name: toName,
        otp,
        time: formattedTime,
      },
    });
  }

  async sendSmsOtp(phoneNumber: string, otp: string): Promise<void> {
    await this.smsChannel.send({
      userId: 'system',
      notificationId: `otp-sms-${Date.now()}`,
      phoneNumber,
      title: 'Shiffa OTP',
      message: `Votre code de verification Shiffa est : ${otp}`,
      category: notification_category.SECURITY_ALERT,
    });
  }

  /**
   * Universal OTP sender - attempts to send via all available channels for the user
   */
  async sendOtpToAllChannels(
    user: {
      email?: string;
      phoneNumber?: string;
      firstName?: string;
      lastName?: string;
    },
    otp: string,
    expirationTime: Date,
  ): Promise<void> {
    const userName = user.firstName || user.lastName || 'User';

    // Fire and forget execution to prevent blocking the HTTP request
    Promise.resolve()
      .then(async () => {
        // 1. Send via Email if user has an email address
        if (user.email) {
          try {
            await this.sendEmailOtp(user.email, otp, userName, expirationTime);
          } catch (error) {
            this.logger.error(
              `Failed to send email OTP to ${user.email}: ${error.message}`,
            );
          }
        }

        // 2. Send via SMS if phoneNumber exists
        if (user.phoneNumber) {
          try {
            await this.sendSmsOtp(user.phoneNumber, otp);
            this.logger.log(`SMS OTP sent to ${user.phoneNumber}`);
          } catch (error) {
            this.logger.warn(
              `Failed to send SMS OTP to ${user.phoneNumber}: ${error.message}`,
            );
          }
        }
      })
      .catch((err) => {
        this.logger.error(
          `Unexpected error in background OTP sending: ${err.message}`,
          err.stack,
        );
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

      await this.sendOtpToAllChannels(user, otp, expirationTime);

      this.logger.log(`OTP regenerated for ${email}: ${otp}`);
      return 'A new OTP has been sent to your email and/or phone.';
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
      const user = await this.userRepository.findByEmailOrPhoneWithOtp(email);
      if (!user) throw new UserNotFoundException();
      if (user.verificationExpiresAt < new Date()) {
        throw new OTPExpiredException();
      }
      const isTestOtp =
        otp === '000000' && TEST_USERS_EMAILS.includes(email.toLowerCase());
      const isValidOtp = isTestOtp || (await bcrypt.compare(otp, user.otp));
      if (!isValidOtp) {
        throw new InvalidOTPException();
      }
      if (user.email) user.isEmailVerified = true;
      if (user.phoneNumber) user.isPhoneVerified = true;
      user.otp = null;
      user.verificationExpiresAt = null;
      await this.userRepository.save(user);
      return { msg: 'Verified and logged in successfully.' };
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
