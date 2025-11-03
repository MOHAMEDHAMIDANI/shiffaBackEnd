import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { DatabaseException, InvalidOTPException, OTPExpiredException, UserNotFoundException } from 'src/common/exceptions/custom.exceptions';
import { customAlphabet } from 'nanoid'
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
    ) {
    }
    private readonly logger = new Logger(OtpService.name);
    async generateOtp(phoneNumber?: number): Promise<string> {
        const otpGenerator = customAlphabet('0123456789', 6);
        return otpGenerator();
    }
    async regenerateOtp(regenerateOtpDto: SendOtpDto): Promise<string> {
        const { phoneNumber } = regenerateOtpDto;
        this.logger.log(`Regenerating OTP for phoneNumber: ${phoneNumber}`);
        try {
            const user = await this.userRepository.findOneByphoneNumber(phoneNumber);
            if (!user) {
                throw new UserNotFoundException();
            }
            const otp = await this.generateOtp();
            this.logger.log(`Generated OTP: ${otp} for phoneNumber: ${phoneNumber}`);
            const hashedOtp = await bcrypt.hash(otp, 10);
            user.otp = hashedOtp;
            user.verificationExpiresAt = new Date(Date.now() + 10 * 60 * 1000);
            await this.userRepository.save(user);
            // await this.sendOtp(phoneNumber, otp);
            this.logger.log(`OTP regenerated for ${phoneNumber}: ${otp}`);
            return 'A new OTP has been sent to your phone number.';
        } catch (error) {
            if (error instanceof UserNotFoundException || error instanceof UnauthorizedException) {
                throw error;
            }
            this.logger.error('Failed to regenerate OTP', error);
            throw new DatabaseException('Failed to regenerate OTP');
        }
    }

    async VerifyOtp(VerifyOtpDto: VerifyOtpDto, res: Response): Promise<{ msg: string }> {
        const { phoneNumber, otp } = VerifyOtpDto;
        try {
            const user = await this.userRepository.findOneByphoneNumber(phoneNumber);
            if (!user) {
                throw new UserNotFoundException();
            }
            if (user.verificationExpiresAt < new Date()) {
                throw new OTPExpiredException();
            }
            const isValidOtp = await bcrypt.compare(otp, user.otp);
            if (!isValidOtp) {
                throw new InvalidOTPException();
            }
            user.isPhoneVerified = true;
            user.otp = null;
            user.verificationExpiresAt = null;
            await this.userRepository.save(user);
            return { msg: 'Phone verified and logged in successfully.' };
        } catch (error) {
            if (error instanceof UserNotFoundException ||
                error instanceof OTPExpiredException ||
                error instanceof InvalidOTPException) {
                throw error;
            }
            this.logger.error('OTP verification failed', error);
            throw new DatabaseException('OTP verification process failed');
        }
    }
}
