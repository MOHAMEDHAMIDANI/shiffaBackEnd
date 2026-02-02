import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import * as bcrypt from 'bcrypt';
import { JwtService } from '@nestjs/jwt';
import { UserRepository } from 'src/user/user.repository';
import { LoginUserDto, signUpDto } from './dto/auth.dto';
import { role_type } from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';
import { OtpService } from 'src/otp/otp.service';
import { VerifyOtpDto } from 'src/otp/dto/verify-otp.dto';
import {
  InvalidOTPException,
  OTPExpiredException,
} from 'src/common/exceptions/custom.exceptions';
import { SendOtpDto } from 'src/otp/dto/send-otp.dto';
import { patientRepository } from 'src/patient/patient.repository';
import { CreateClinicOwnerDto } from 'src/clinic_owner/dto/create-clinic_owner.dto';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';
import Redis from 'ioredis';
import { REDIS_CLIENTS } from 'src/redis/redis.module';
//TODO: Implement proper error handling and logging
//TODO: Implement rate limiting for login and OTP generation
//TODO: Ensure secure storage and transmission of OTPs
//TODO: add notifications and sms service integration
@Injectable()
export class AuthService {
  constructor(
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
    private readonly userRepository: UserRepository,
    private readonly patientRepository: patientRepository,
    private readonly OtpService: OtpService,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
    @Inject(REDIS_CLIENTS.CACHE) private readonly redisCache: Redis,
  ) {}
  logger = new Logger(AuthService.name);
  private getSignupOtpKey(email: string) {
    return `signup:otp:${email.toLowerCase()}`;
  }

  private getOtpExpiryMs() {
    return 10 * 60 * 1000;
  }

  async login(loginDto: LoginUserDto, res: Response) {
    const { firstName, lastName, phoneNumber } = loginDto;
    const user = await this.userRepository.findOneByFirsNameAndLastNameAndPhone(
      firstName,
      lastName,
      phoneNumber,
    );
    if (!user) {
      throw new BadRequestException('User does not exist');
    }
    if (!user.email) {
      throw new BadRequestException(
        'User email is missing. Please contact support.',
      );
    }
    this.logger.log(
      `Logging in user with email: ${user.email}, phoneNumber: ${user.phoneNumber} firstName: ${user.firstName} lastName: ${user.lastName} `,
    );
    const otp = await this.OtpService.generateOtp();
    this.logger.log(`Generated OTP: ${otp} for email: ${user.email}`);
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const expirationTime = new Date(Date.now() + 5 * 60 * 1000);
    await this.userRepository.update(user.id, {
      otp: hashedOtp,
      verificationExpiresAt: expirationTime,
    });
    const userName = user.firstName || user.lastName || 'User';
    await this.OtpService.sendEmailOtp(
      user.email,
      otp,
      userName,
      expirationTime,
    );
    return res.send({ message: 'OTP sent to your email', email: user.email });
  }

  async register(createUserDto: signUpDto, res: Response): Promise<Response> {
    const { email, phoneNumber, firstName, lastName } = createUserDto;
    this.logger.log(
      `Registering user with email: ${email}, phoneNumber: ${phoneNumber} firstName: ${firstName} lastName: ${lastName} `,
    );
    const existingUser = await this.userRepository.findOneByEmailOrPhone(
      email,
      phoneNumber,
    );
    if (existingUser) {
      throw new BadRequestException('User already exists');
    }

    const otp = await this.OtpService.generateOtp();
    this.logger.log(`Generated OTP: ${otp} for email: ${email}`);
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const expirationTime = new Date(Date.now() + 5 * 60 * 1000);
    const pendingPayload = {
      firstName,
      lastName,
      email: email.toLowerCase(),
      phoneNumber,
      role: role_type.PATIENT,
      otpHash: hashedOtp,
      expiresAt: expirationTime.getTime(),
    };

    await this.redisCache.set(
      this.getSignupOtpKey(email),
      JSON.stringify(pendingPayload),
      'EX',
      5 * 60,
    );
    const userName = firstName || lastName || 'User';
    await this.OtpService.sendEmailOtp(email, otp, userName, expirationTime);
    return res.send({ message: 'OTP sent to your email', email });
  }

  async logout(res: Response) {
    res.clearCookie('access_token');
    res.clearCookie('refresh_token');
    res.send({ message: 'Logged out' });
  }

  private async issueTokens(user: UserEntity, res: Response): Promise<void> {
    const payload = {
      role: user.role,
      phoneNumber: user.phoneNumber,
      email: user.email,
      sub: user.id,
    };
    const accessToken = this.jwtService.sign(payload, {
      secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
      expiresIn: '1d',
    });
    const refreshToken = this.jwtService.sign(payload, {
      secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
      expiresIn: '7d',
    });
    const IS_Production = this.configService.get('IS_Production');
    this.logger.warn(IS_Production);
    res.cookie('access_token', accessToken, {
      httpOnly: false,
      secure: IS_Production,
      sameSite: IS_Production ? 'none' : 'lax',
      maxAge: 24 * 60 * 60 * 1000, // 1 day
    });

    res.cookie('refresh_token', refreshToken, {
      httpOnly: false,
      secure: IS_Production,
      sameSite: IS_Production ? 'none' : 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });
    res.json({
      user: user,
      access_token: accessToken,
      refresh_token: refreshToken,
    });
  }

  async refreshToken(req: Request, res: Response) {
    const refreshToken = req.cookies['refresh_token'];
    console.log(refreshToken);
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token not found');
    }

    let payload;

    try {
      payload = this.jwtService.verify(refreshToken, {
        secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
      });
    } catch (error) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    const user = await this.userRepository.findOneById(payload.sub);

    if (!user) {
      throw new BadRequestException('User no longer exists');
    }
    const accessToken = this.jwtService.sign(
      { phoneNumber: user.phoneNumber, sub: user.id, role: user.role },
      {
        secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
        expiresIn: '15m',
      },
    );
    const refreshTokenExpiresIn = Math.floor(payload.exp - Date.now() / 1000);
    if (refreshTokenExpiresIn < 60 * 60 * 24) {
      const newRefreshToken = this.jwtService.sign(
        { phoneNumber: user.phoneNumber, sub: user.id, role: user.role },
        {
          secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
          expiresIn: '7d',
        },
      );

      res.cookie('refresh_token', newRefreshToken, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
      });
    }
    res.cookie('access_token', accessToken, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
    });

    return res.json({ accessToken });
  }

  async getProfileOfUser(id: string) {
    const user = await this.userRepository.findOneById(id);
    if (!user) {
      throw new BadRequestException('User not found');
    }
    return user;
  }
  async getAllUsers() {
    return await this.userRepository.findAll();
  }
  async deleteUser(id: string) {
    await this.userRepository.delete(id);
  }
  async verifyOtp(verifyOtpDto: VerifyOtpDto, res: Response) {
    const { email, otp } = verifyOtpDto;
    const normalizedEmail = email.toLowerCase();

    const existingUser =
      await this.userRepository.findOneByEmail(normalizedEmail);
    if (existingUser) {
      const isVerified = await this.OtpService.VerifyOtp(
        { email: normalizedEmail, otp },
        res,
      );
      if (isVerified) {
        await this.issueTokens(existingUser, res);
        return;
      }
      throw new OTPExpiredException(
        'OTP verification failed or its not valid try again',
      );
    }

    const pendingRaw = await this.redisCache.get(
      this.getSignupOtpKey(normalizedEmail),
    );
    if (!pendingRaw) {
      throw new OTPExpiredException('OTP has expired or is invalid');
    }

    const pending = JSON.parse(pendingRaw);
    if (pending.expiresAt < Date.now()) {
      await this.redisCache.del(this.getSignupOtpKey(normalizedEmail));
      throw new OTPExpiredException('OTP has expired');
    }

    const isValidOtp = await bcrypt.compare(String(otp), pending.otpHash);
    if (!isValidOtp) {
      throw new InvalidOTPException('Invalid OTP');
    }

    const user = await this.userRepository.create({
      firstName: pending.firstName,
      lastName: pending.lastName,
      email: pending.email,
      role: pending.role ?? role_type.PATIENT,
      phoneNumber: pending.phoneNumber,
      otp: null,
    });

    if (user.role === role_type.PATIENT) {
      await this.patientRepository.attachUserToPatient(user.id);
    }

    user.isEmailVerified = true;
    user.verificationExpiresAt = null;
    await this.userRepository.save(user);
    await this.redisCache.del(this.getSignupOtpKey(normalizedEmail));
    await this.issueTokens(user, res);
  }
  async regenerateOtp(signUpDto: SendOtpDto, res: Response) {
    const { email } = signUpDto;
    const normalizedEmail = email.toLowerCase();
    const existingUser =
      await this.userRepository.findOneByEmail(normalizedEmail);

    if (existingUser) {
      const message = await this.OtpService.regenerateOtp({
        email: normalizedEmail,
      });
      return res.send({ message, email: normalizedEmail });
    }

    const pendingRaw = await this.redisCache.get(
      this.getSignupOtpKey(normalizedEmail),
    );
    if (!pendingRaw) {
      throw new OTPExpiredException('No pending signup found for this email');
    }

    const otp = await this.OtpService.generateOtp();
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const pending = JSON.parse(pendingRaw);
    const expirationTime = new Date(Date.now() + 15 * 60 * 1000);
    pending.otpHash = hashedOtp;
    pending.expiresAt = expirationTime.getTime();
    await this.redisCache.set(
      this.getSignupOtpKey(normalizedEmail),
      JSON.stringify(pending),
      'EX',
      15 * 60,
    );
    const userName = pending.firstName || pending.lastName || 'User';
    await this.OtpService.sendEmailOtp(
      normalizedEmail,
      otp,
      userName,
      expirationTime,
    );
    return res.send({
      message: 'A new OTP has been sent to your email.',
      email: normalizedEmail,
    });
  }
  async createAdminUser(
    createUserDto: signUpDto,
    res: Response,
  ): Promise<Response> {
    const { email, phoneNumber, firstName, lastName } = createUserDto;
    this.logger.log(
      `Registering user as admin  with email: ${email}, phoneNumber: ${phoneNumber} firstName: ${firstName} lastName: ${lastName} `,
    );
    const otp = await this.OtpService.generateOtp();
    this.logger.log(`Generated OTP: ${otp} for email: ${email}`);
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const expirationTime = new Date(Date.now() + 15 * 60 * 1000);
    const pendingPayload = {
      firstName,
      lastName,
      email: email.toLowerCase(),
      phoneNumber,
      role: role_type.ADMIN,
      otpHash: hashedOtp,
      expiresAt: expirationTime.getTime(),
    };
    await this.redisCache.set(
      this.getSignupOtpKey(email),
      JSON.stringify(pendingPayload),
      'EX',
      15 * 60,
    );
    const userName = firstName || lastName || 'User';
    await this.OtpService.sendEmailOtp(email, otp, userName, expirationTime);
    return res.send({ message: 'OTP sent to your email', email });
  }

  async createClinicOwnerUser(
    createClinicOwnerDto: CreateClinicOwnerDto,
    res: Response,
  ): Promise<Response> {
    const { user, businessLicense } = createClinicOwnerDto;
    this.logger.log(
      `Registering user as clinic owner with email: ${user} , with business license: ${businessLicense} `,
    );
    const { email, phoneNumber, firstName, lastName } = user;
    const createdUser = await this.userRepository.create({
      firstName: firstName,
      lastName: lastName,
      email: email,
      role: role_type.CLINIC_OWNER,
      phoneNumber: phoneNumber,
      otp: null,
    });
    const clinicOwner = await this.clinicOwnerRepository.createCLinicOwner(
      businessLicense,
      createdUser,
    );
    await this.clinicOwnerRepository.save(clinicOwner);
    if (!clinicOwner)
      throw new BadRequestException('Unable to create clinic owner user');
    return res.send({ message: 'Clinic owner user created successfully' });
  }
  async getUserFromToken(id: string) {
    const user = await this.userRepository.findOneById(id);
    if (!user) {
      throw new BadRequestException('User not found');
    }
    return user;
  }
}
