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
import {
  SecurityAuditService,
  SecurityEventType,
} from 'src/common/services/security-audit.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicStaffEntity } from 'src/clinic_staff/entity/clinic_staff.entity';
import { ALL_CLINIC_ROLES, staff_permission } from 'src/common/enum/all.enum';

@Injectable()
export class AuthService {
  // Security constants
  private readonly OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes (standardized)
  private readonly MAX_OTP_ATTEMPTS = 5; // Maximum failed OTP attempts before lockout
  private readonly LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes lockout
  private readonly REFRESH_TOKEN_BLACKLIST_TTL = 7 * 24 * 60 * 60; // 7 days (same as refresh token expiry)

  constructor(
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
    private readonly userRepository: UserRepository,
    private readonly patientRepository: patientRepository,
    private readonly OtpService: OtpService,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
    @Inject(REDIS_CLIENTS.CACHE) private readonly redisCache: Redis,
    private readonly securityAuditService: SecurityAuditService,
    @InjectRepository(ClinicStaffEntity)
    private readonly clinicStaffRepo: Repository<ClinicStaffEntity>,
  ) {}
  logger = new Logger(AuthService.name);

  // Redis key helpers
  private getSignupOtpKey(email: string) {
    return `signup:otp:${email.toLowerCase()}`;
  }

  private getOtpAttemptsKey(email: string) {
    return `otp:attempts:${email.toLowerCase()}`;
  }

  private getAccountLockoutKey(email: string) {
    return `account:lockout:${email.toLowerCase()}`;
  }

  private getRefreshTokenBlacklistKey(token: string) {
    return `refresh:token:blacklist:${token}`;
  }

  private getRefreshTokenUserKey(userId: string) {
    return `refresh:token:user:${userId}`;
  }

  /**
   * Get cookie options with explicit path and security settings
   */
  private getCookieOptions(maxAge: number) {
    const isProduction =
      this.configService.get<string>('NODE_ENV') === 'production';

    // For cross-origin cookies to work in development (different ports),
    // we need sameSite: 'none' with secure: true, but browsers require HTTPS for this.
    // Since we're on HTTP in development, we'll use 'lax' which works for same-site requests.
    // If frontend and backend are on different ports, consider using a proxy or HTTPS.
    return {
      httpOnly: true,
      secure: isProduction,
      sameSite: (isProduction ? 'strict' : 'lax') as 'strict' | 'lax',
      path: '/',
      maxAge,
    };
  }

  /**
   * Check if account is locked due to too many failed OTP attempts
   */
  private async isAccountLocked(email: string): Promise<boolean> {
    const lockoutKey = this.getAccountLockoutKey(email);
    const lockoutData = await this.redisCache.get(lockoutKey);
    return lockoutData !== null;
  }

  /**
   * Lock account after too many failed OTP attempts
   */
  private async lockAccount(email: string): Promise<void> {
    const lockoutKey = this.getAccountLockoutKey(email);
    await this.redisCache.set(
      lockoutKey,
      JSON.stringify({ lockedAt: Date.now() }),
      'EX',
      Math.floor(this.LOCKOUT_DURATION_MS / 1000),
    );

    this.logSecurityEvent({
      eventType: SecurityEventType.ACCOUNT_LOCKED,
      email: email.toLowerCase(),
      metadata: { reason: 'Too many failed OTP attempts' },
      timestamp: new Date(),
    });
  }

  /**
   * Increment failed OTP attempt counter
   */
  private async incrementOtpAttempts(email: string): Promise<number> {
    const attemptsKey = this.getOtpAttemptsKey(email);
    const attempts = await this.redisCache.incr(attemptsKey);
    await this.redisCache.expire(
      attemptsKey,
      Math.floor(this.LOCKOUT_DURATION_MS / 1000),
    );

    if (attempts >= this.MAX_OTP_ATTEMPTS) {
      await this.lockAccount(email);
    }

    return attempts;
  }

  /**
   * Reset OTP attempt counter on successful verification
   */
  private async resetOtpAttempts(email: string): Promise<void> {
    const attemptsKey = this.getOtpAttemptsKey(email);
    await this.redisCache.del(attemptsKey);
  }

  /**
   * Check if refresh token is blacklisted
   */
  private async isRefreshTokenBlacklisted(token: string): Promise<boolean> {
    const blacklistKey = this.getRefreshTokenBlacklistKey(token);
    const isBlacklisted = await this.redisCache.exists(blacklistKey);
    return isBlacklisted === 1;
  }

  /**
   * Blacklist a refresh token
   */
  private async blacklistRefreshToken(token: string): Promise<void> {
    const blacklistKey = this.getRefreshTokenBlacklistKey(token);
    await this.redisCache.set(
      blacklistKey,
      '1',
      'EX',
      this.REFRESH_TOKEN_BLACKLIST_TTL,
    );
  }

  /**
   * Store refresh token for user (for logout invalidation)
   */
  private async storeRefreshTokenForUser(
    userId: string,
    token: string,
  ): Promise<void> {
    const userTokenKey = this.getRefreshTokenUserKey(userId);
    await this.redisCache.sadd(userTokenKey, token);
    await this.redisCache.expire(
      userTokenKey,
      this.REFRESH_TOKEN_BLACKLIST_TTL,
    );
  }

  /**
   * Blacklist all refresh tokens for a user
   */
  private async blacklistAllUserRefreshTokens(userId: string): Promise<void> {
    const userTokenKey = this.getRefreshTokenUserKey(userId);
    const tokens = await this.redisCache.smembers(userTokenKey);

    if (tokens.length > 0) {
      await Promise.all(
        tokens.map((token) => this.blacklistRefreshToken(token)),
      );
      await this.redisCache.del(userTokenKey);
    }
  }

  /**
   * Non-blocking security audit logging - doesn't throw errors
   */
  private async logSecurityEvent(
    log: Parameters<SecurityAuditService['logEvent']>[0],
  ): Promise<void> {
    // Fire and forget - don't block authentication flow
    this.securityAuditService.logEvent(log).catch((error) => {
      this.logger.warn(
        `Security audit logging failed (non-critical): ${error.message}`,
      );
    });
  }

  async login(loginDto: LoginUserDto, req: Request, res: Response) {
    const firstName = loginDto.firstName?.trim();
    const lastName = loginDto.lastName?.trim();
    const phoneNumber = loginDto.phoneNumber?.trim();
    
    console.log(`Login attempt for phone: ${phoneNumber}, name: ${firstName} ${lastName}`);
    const user = await this.userRepository.findOneByFirsNameAndLastNameAndPhone(
      firstName,
      lastName,
      phoneNumber,
    );
    if (!user) {
      this.logSecurityEvent({
        eventType: SecurityEventType.LOGIN_FAILED,
        email: loginDto.phoneNumber,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        metadata: { reason: 'User does not exist' },
        timestamp: new Date(),
      });
      throw new BadRequestException('User does not exist');
    }
    if (!user.email) {
      throw new BadRequestException(
        'User email is missing. Please contact support.',
      );
    }

    // Check if user is active (especially for invited staff)
    if (!user.isActive && user.invitationToken) {
      this.logSecurityEvent({
        eventType: SecurityEventType.LOGIN_FAILED,
        userId: user.id,
        email: user.email,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        metadata: { reason: 'Account not activated (pending invitation)' },
        timestamp: new Date(),
      });
      throw new BadRequestException(
        "Votre compte n'est pas encore activé. Veuillez utiliser le lien d'invitation envoyé à votre email pour activer votre compte.",
      );
    }

    // Check if account is locked
    if (await this.isAccountLocked(user.email)) {
      this.logSecurityEvent({
        eventType: SecurityEventType.LOGIN_FAILED,
        userId: user.id,
        email: user.email,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        metadata: { reason: 'Account locked due to too many failed attempts' },
        timestamp: new Date(),
      });
      throw new BadRequestException(
        'Account is temporarily locked due to too many failed login attempts. Please try again in 15 minutes.',
      );
    }

    this.logSecurityEvent({
      eventType: SecurityEventType.LOGIN_ATTEMPT,
      userId: user.id,
      email: user.email,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      timestamp: new Date(),
    });

    this.logger.log(`Login attempt for user: ${user.email}`);
    const otp = await this.OtpService.generateOtp();
    this.logger.debug(`OTP ${otp} generated for email: ${user.email}`);
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const expirationTime = new Date(Date.now() + this.OTP_EXPIRY_MS);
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

    this.logSecurityEvent({
      eventType: SecurityEventType.OTP_SENT,
      userId: user.id,
      email: user.email,
      ipAddress: req.ip,
      timestamp: new Date(),
    });

    return res.send({ message: 'OTP sent to your email', email: user.email });
  }

  async register(
    createUserDto: signUpDto,
    req: Request,
    res: Response,
  ): Promise<Response> {
    const { email, phoneNumber, firstName, lastName } = createUserDto;
    this.logger.log(`Registration attempt for email: ${email}`);
    const existingUser = await this.userRepository.findOneByEmailOrPhone(
      email,
      phoneNumber,
    );
    if (existingUser) {
      throw new BadRequestException('User already exists');
    }

    // Check if account is locked (for existing email during signup)
    if (await this.isAccountLocked(email)) {
      throw new BadRequestException(
        'Account is temporarily locked due to too many failed attempts. Please try again in 15 minutes.',
      );
    }

    const otp = await this.OtpService.generateOtp();
    this.logger.debug(`OTP ${otp} generated for email: ${email}`);
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const expirationTime = new Date(Date.now() + this.OTP_EXPIRY_MS);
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
      Math.floor(this.OTP_EXPIRY_MS / 1000),
    );
    const userName = firstName || lastName || 'User';
    await this.OtpService.sendEmailOtp(email, otp, userName, expirationTime);

    this.logSecurityEvent({
      eventType: SecurityEventType.OTP_SENT,
      email: email.toLowerCase(),
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      metadata: { action: 'registration' },
      timestamp: new Date(),
    });

    return res.send({ message: 'OTP sent to your email', email });
  }

  async logout(req: Request, res: Response) {
    const refreshToken = req.cookies['refresh_token'];
    const userId = req.user?.sub;

    // Blacklist the refresh token if it exists
    if (refreshToken) {
      await this.blacklistRefreshToken(refreshToken);
    }

    // Blacklist all refresh tokens for this user
    if (userId) {
      await this.blacklistAllUserRefreshTokens(userId);

      this.logSecurityEvent({
        eventType: SecurityEventType.LOGOUT,
        userId,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        timestamp: new Date(),
      });
    }

    // Clear cookies with explicit path
    res.clearCookie('access_token', { path: '/' });
    res.clearCookie('refresh_token', { path: '/' });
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
      expiresIn: '15m',
    });
    const refreshToken = this.jwtService.sign(payload, {
      secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
      expiresIn: '7d',
    });

    // Store refresh token for user (for logout invalidation)
    await this.storeRefreshTokenForUser(user.id, refreshToken);

    // Set cookies with explicit path and security settings
    res.cookie(
      'access_token',
      accessToken,
      this.getCookieOptions(15 * 60 * 1000),
    );
    res.cookie(
      'refresh_token',
      refreshToken,
      this.getCookieOptions(7 * 24 * 60 * 60 * 1000),
    );

    // Only return sanitized user data — tokens are in httpOnly cookies only
    const { otp, verificationExpiresAt, ...safeUser } = user as any;
    res.json({ user: safeUser });
  }

  async refreshToken(req: Request, res: Response) {
    const refreshToken = req.cookies['refresh_token'];
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token not found');
    }

    // Check if token is blacklisted
    if (await this.isRefreshTokenBlacklisted(refreshToken)) {
      this.logSecurityEvent({
        eventType: SecurityEventType.TOKEN_BLACKLISTED,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        metadata: { reason: 'Blacklisted refresh token used' },
        timestamp: new Date(),
      });
      throw new UnauthorizedException('Refresh token has been revoked');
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
    let newRefreshToken: string | null = null;

    // Rotate refresh token if it expires in less than 24 hours
    if (refreshTokenExpiresIn < 60 * 60 * 24) {
      // Blacklist the old refresh token
      await this.blacklistRefreshToken(refreshToken);

      // Generate new refresh token
      newRefreshToken = this.jwtService.sign(
        { phoneNumber: user.phoneNumber, sub: user.id, role: user.role },
        {
          secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
          expiresIn: '7d',
        },
      );

      // Store new token and remove old one from user's token set
      await this.storeRefreshTokenForUser(user.id, newRefreshToken);
      const userTokenKey = this.getRefreshTokenUserKey(user.id);
      await this.redisCache.srem(userTokenKey, refreshToken);

      res.cookie(
        'refresh_token',
        newRefreshToken,
        this.getCookieOptions(7 * 24 * 60 * 60 * 1000),
      );
    }

    res.cookie(
      'access_token',
      accessToken,
      this.getCookieOptions(15 * 60 * 1000),
    );

    this.logSecurityEvent({
      eventType: SecurityEventType.TOKEN_REFRESH,
      userId: user.id,
      email: user.email,
      ipAddress: req.ip,
      metadata: { tokenRotated: newRefreshToken !== null },
      timestamp: new Date(),
    });

    return res.json({ message: 'Token refreshed' });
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
  async verifyOtp(verifyOtpDto: VerifyOtpDto, req: Request, res: Response) {
    const { email, otp } = verifyOtpDto;
    const normalizedEmail = email.toLowerCase();

    // Check if account is locked
    if (await this.isAccountLocked(normalizedEmail)) {
      this.logSecurityEvent({
        eventType: SecurityEventType.OTP_FAILED,
        email: normalizedEmail,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        metadata: { reason: 'Account locked' },
        timestamp: new Date(),
      });
      throw new BadRequestException(
        'Account is temporarily locked due to too many failed OTP attempts. Please try again in 15 minutes.',
      );
    }

    const existingUser =
      await this.userRepository.findOneByEmail(normalizedEmail);
    if (existingUser) {
      const isVerified = await this.OtpService.VerifyOtp(
        { email: normalizedEmail, otp },
        res,
      );
      if (isVerified) {
        // Reset failed attempts on successful verification
        await this.resetOtpAttempts(normalizedEmail);

        this.logSecurityEvent({
          eventType: SecurityEventType.OTP_VERIFIED,
          userId: existingUser.id,
          email: normalizedEmail,
          ipAddress: req.ip,
          timestamp: new Date(),
        });

        this.logSecurityEvent({
          eventType: SecurityEventType.LOGIN_SUCCESS,
          userId: existingUser.id,
          email: normalizedEmail,
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
          timestamp: new Date(),
        });

        await this.issueTokens(existingUser, res);
        return;
      }

      // Increment failed attempts
      const attempts = await this.incrementOtpAttempts(normalizedEmail);

      this.logSecurityEvent({
        eventType: SecurityEventType.OTP_FAILED,
        userId: existingUser.id,
        email: normalizedEmail,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        metadata: { attempts, maxAttempts: this.MAX_OTP_ATTEMPTS },
        timestamp: new Date(),
      });

      throw new OTPExpiredException(
        `OTP verification failed. ${this.MAX_OTP_ATTEMPTS - attempts} attempts remaining.`,
      );
    }

    // Handle signup OTP verification
    const pendingRaw = await this.redisCache.get(
      this.getSignupOtpKey(normalizedEmail),
    );
    if (!pendingRaw) {
      this.logSecurityEvent({
        eventType: SecurityEventType.OTP_FAILED,
        email: normalizedEmail,
        ipAddress: req.ip,
        metadata: { reason: 'No pending OTP found' },
        timestamp: new Date(),
      });
      throw new OTPExpiredException('OTP has expired or is invalid');
    }

    const pending = JSON.parse(pendingRaw);
    if (pending.expiresAt < Date.now()) {
      await this.redisCache.del(this.getSignupOtpKey(normalizedEmail));
      throw new OTPExpiredException('OTP has expired');
    }

    const isValidOtp = await bcrypt.compare(String(otp), pending.otpHash);
    if (!isValidOtp) {
      // Increment failed attempts for signup
      const attempts = await this.incrementOtpAttempts(normalizedEmail);

      this.logSecurityEvent({
        eventType: SecurityEventType.OTP_FAILED,
        email: normalizedEmail,
        ipAddress: req.ip,
        metadata: {
          reason: 'Invalid OTP',
          attempts,
          maxAttempts: this.MAX_OTP_ATTEMPTS,
        },
        timestamp: new Date(),
      });

      throw new InvalidOTPException(
        `Invalid OTP. ${this.MAX_OTP_ATTEMPTS - attempts} attempts remaining.`,
      );
    }

    // Reset failed attempts on successful verification
    await this.resetOtpAttempts(normalizedEmail);

    const user = await this.userRepository.create({
      firstName: pending.firstName,
      lastName: pending.lastName,
      email: pending.email,
      role: pending.role ?? role_type.PATIENT,
      phoneNumber: pending.phoneNumber,
      otp: null,
    });

    if (user.role === role_type.PATIENT) {
      // Create a basic patient record for the new user
      try {
        await this.patientRepository.createPatient({
          userId: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
        } as any);
      } catch {
        // Patient record may already exist or creation may fail — non-blocking
      }
    }

    user.isEmailVerified = true;
    user.verificationExpiresAt = null;
    await this.userRepository.save(user);
    await this.redisCache.del(this.getSignupOtpKey(normalizedEmail));

    this.logSecurityEvent({
      eventType: SecurityEventType.OTP_VERIFIED,
      userId: user.id,
      email: normalizedEmail,
      ipAddress: req.ip,
      metadata: { action: 'registration' },
      timestamp: new Date(),
    });

    await this.issueTokens(user, res);
  }
  async regenerateOtp(signUpDto: SendOtpDto, req: Request, res: Response) {
    const { email } = signUpDto;
    const normalizedEmail = email.toLowerCase();
    const existingUser =
      await this.userRepository.findOneByEmail(normalizedEmail);

    if (existingUser) {
      const message = await this.OtpService.regenerateOtp({
        email: normalizedEmail,
      });

      this.logSecurityEvent({
        eventType: SecurityEventType.OTP_SENT,
        userId: existingUser.id,
        email: normalizedEmail,
        ipAddress: req.ip,
        metadata: { action: 'regenerate' },
        timestamp: new Date(),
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
    const expirationTime = new Date(Date.now() + this.OTP_EXPIRY_MS);
    pending.otpHash = hashedOtp;
    pending.expiresAt = expirationTime.getTime();
    await this.redisCache.set(
      this.getSignupOtpKey(normalizedEmail),
      JSON.stringify(pending),
      'EX',
      Math.floor(this.OTP_EXPIRY_MS / 1000),
    );
    const userName = pending.firstName || pending.lastName || 'User';
    await this.OtpService.sendEmailOtp(
      normalizedEmail,
      otp,
      userName,
      expirationTime,
    );

    this.logSecurityEvent({
      eventType: SecurityEventType.OTP_SENT,
      email: normalizedEmail,
      ipAddress: req.ip,
      metadata: { action: 'regenerate_signup' },
      timestamp: new Date(),
    });

    return res.send({
      message: 'A new OTP has been sent to your email.',
      email: normalizedEmail,
    });
  }
  async createAdminUser(
    createUserDto: signUpDto,
    req: Request,
    res: Response,
  ): Promise<Response> {
    const { email, phoneNumber, firstName, lastName } = createUserDto;
    this.logger.log(`Admin registration attempt for email: ${email}`);
    const otp = await this.OtpService.generateOtp();
    this.logger.debug(`OTP ${otp} generated for admin email: ${email}`);
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const expirationTime = new Date(Date.now() + this.OTP_EXPIRY_MS);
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
      Math.floor(this.OTP_EXPIRY_MS / 1000),
    );
    const userName = firstName || lastName || 'User';
    await this.OtpService.sendEmailOtp(email, otp, userName, expirationTime);

    this.logSecurityEvent({
      eventType: SecurityEventType.OTP_SENT,
      email: email.toLowerCase(),
      ipAddress: req.ip,
      metadata: { action: 'admin_registration', createdBy: req.user?.sub },
      timestamp: new Date(),
    });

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

    // Enrich response with staff permissions for clinic roles
    const staffRoles = ALL_CLINIC_ROLES.map((r) => r as string);
    if (user.role === role_type.CLINIC_OWNER) {
      // Owner gets all permissions implicitly
      return { ...user, permissions: Object.values(staff_permission) };
    }
    if (staffRoles.includes(user.role)) {
      // Load staff records with customRole (eager) to merge both permission sources
      const staffRecords = await this.clinicStaffRepo.find({
        where: { userId: id },
      });
      // Union: direct permissions + custom role template permissions (deduplicated)
      const perms = new Set<string>();
      for (const s of staffRecords) {
        for (const p of s.permissions ?? []) perms.add(p);
        for (const p of s.customRole?.permissions ?? []) perms.add(p);
      }
      return { ...user, permissions: Array.from(perms) };
    }

    return { ...user, permissions: [] };
  }
}
