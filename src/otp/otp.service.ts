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
  ) { }
  private readonly logger = new Logger(OtpService.name);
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
    const serviceId = this.configService.get<string>('EMAILJS_SERVICE_ID');
    const templateId = this.configService.get<string>('EMAILJS_TEMPLATE_ID');
    const publicKey = this.configService.get<string>('EMAILJS_PUBLIC_KEY');
    const privateKey = this.configService.get<string>('EMAILJS_PRIVATE_KEY');
    console.log(otp)
    if (!serviceId || !templateId || !publicKey || !privateKey) {
      throw new BadRequestException(
        'EmailJS configuration is missing. Please set EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY, and EMAILJS_PRIVATE_KEY.',
      );
    }

    const formattedTime = expirationTime.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });

    const payload = {
      service_id: serviceId,
      template_id: templateId,
      user_id: publicKey,
      accessToken: privateKey,
      template_params: {
        to_name: toName,
        email,
        otp,
        time: formattedTime,
      },
    };

    const response = await fetch(
      'https://api.emailjs.com/api/v1.0/email/send',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
    );

    if (!response.ok) {
      const errorText = await response.text();
      this.logger.error(`EmailJS send failed: ${response.status} ${errorText}`);
      throw new BadRequestException('Failed to send OTP email');
    }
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
