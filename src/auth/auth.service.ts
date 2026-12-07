import { findActingDoctorId, findOwnerRoles, isOwnerRole } from 'src/common/ownership/owner-roles';
import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request, Response } from 'express';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { JwtService } from '@nestjs/jwt';
import { UserRepository } from 'src/user/user.repository';
import {
  FindEmailDto,
  FindPhoneDto,
  LoginUserDto,
  RecoverEmailConfirmDto,
  RecoverEmailRequestDto,
  RecoverPhoneConfirmDto,
  RecoverPhoneRequestDto,
  ResetPasswordConfirmDto,
  ResetPasswordRequestDto,
  RestoreAccountDto,
  SetPasswordDto,
  VerifyRestoreOtpDto,
  signUpDto,
  AdminSignUpDto,
} from './dto/auth.dto';
import { normalizeAlgerianPhone } from 'src/common/utils/phone.util';
import { UserEntity } from 'src/user/entity/user.entity';
import { OtpService } from 'src/otp/otp.service';
import { VerifyOtpDto } from 'src/otp/dto/verify-otp.dto';
import {
  InvalidOTPException,
  OTPExpiredException,
  UserNotFoundException,
} from 'src/common/exceptions/custom.exceptions';
import { SendOtpDto } from 'src/otp/dto/send-otp.dto';
import { patientRepository } from 'src/patient/patient.repository';
import { CreateClinicOwnerDto } from 'src/clinic_owner/dto/create-clinic_owner.dto';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';
// import Redis from 'ioredis'; // COMMENTED OUT — replaced by MemoryCacheService
// import { REDIS_CLIENTS } from 'src/redis/redis.module'; // COMMENTED OUT
import { MemoryCacheService } from 'src/cache/memory-cache.service';
import {
  SecurityAuditService,
  SecurityEventType,
} from 'src/common/services/security-audit.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { ensurePatientProfile } from 'src/patient/ensure-patient-profile';
import { ClinicStaffEntity } from 'src/clinic_staff/entity/clinic_staff.entity';
import { ClinicSubscriptionEntity } from 'src/subscription/entity/clinic_subscription.entity';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { ClinicMemberEntity } from 'src/clinic_member/entity/clinic_member.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';

import { FacilityOwnershipEntity } from 'src/clinic_owner/entity/facility_ownership.entity';
import {
  ALL_CLINIC_ROLES,
  role_type,
  staff_permission,
  staff_status,
} from 'src/common/enum/all.enum';
import {
  filterPermissionsByPlan,
  getEffectiveStaffPermissions,
  PROMOTABLE_STAFF_ROLES,
} from 'src/common/permissions/staff-permission-catalog';
import { SubscriptionLifecycleService } from 'src/subscription/subscription-lifecycle.service';

@Injectable()
export class AuthService implements OnModuleInit {
  private DUMMY_HASH: string;
  private privilegeCache = new Map<
    string,
    { value: boolean; expires: number }
  >();

  async onModuleInit() {
    this.DUMMY_HASH = await bcrypt.hash('x', 12);
    this.logger.log('[auth] Security dummy hash generated');
  }

  // Security constants
  private readonly OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes (standardized)
  private readonly MAX_OTP_ATTEMPTS = 5; // Maximum failed OTP attempts before lockout
  private readonly LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes lockout
  private readonly REFRESH_TOKEN_BLACKLIST_TTL = 30 * 24 * 60 * 60; // 30 days (covers staySignedIn)

  private readonly PRIVILEGED_BASE_ROLES = new Set([
    role_type.ADMIN,
    role_type.SUPER_ADMIN,
    role_type.DOCTOR,
    role_type.CLINIC_OWNER,
    role_type.PHARMACY_OWNER,
    role_type.LAB_OWNER,
    role_type.RADIOLOGY_OWNER,
    role_type.HOSPITAL_OWNER,
  ]);

  constructor(
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
    private readonly userRepository: UserRepository,
    private readonly patientRepository: patientRepository,
    private readonly OtpService: OtpService,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
    private readonly redisCache: MemoryCacheService,
    private readonly securityAuditService: SecurityAuditService,
    @InjectRepository(ClinicStaffEntity)
    private readonly clinicStaffRepo: Repository<ClinicStaffEntity>,
    private readonly dataSource: DataSource,
    private readonly subscriptionService: SubscriptionLifecycleService,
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

  private getRestoreOtpKey(email: string) {
    return `restore:otp:${email.toLowerCase()}`;
  }

  private getPasswordAttemptsKey = (identifier: string) => `pwd:attempts:${identifier.toLowerCase()}`;

  /** Wrong code on a recovery challenge: after 5 misses the code is voided (a new one must be requested). */
  private async failOtpChallenge(challengeKey: string): Promise<void> {
    const failKey = `${challengeKey}:fails`;
    const fails = await this.redisCache.incr(failKey);
    if (fails === 1) await this.redisCache.expire(failKey, 15 * 60);
    if (fails >= this.MAX_OTP_ATTEMPTS) {
      await this.redisCache.del(challengeKey);
      await this.redisCache.del(failKey);
      throw new OTPExpiredException('Trop de tentatives. Demandez un nouveau code.');
    }
  }
  private getPasswordLockKey = (identifier: string) => `pwd:lock:${identifier.toLowerCase()}`;
  private getChallengeKey = (id: string) => `otp:challenge:${id}`;

  private maskEmail(email: string): string {
    const [local, domain] = email.split('@');
    if (!domain) return email;
    const [domainName, ...tldParts] = domain.split('.');
    return `${local[0]}***@${domainName[0]}***.${tldParts.join('.')}`;
  }

  private maskPhone(phone: string): string {
    return phone.replace(/(\d{4})\d+(\d{2})$/, '$1****$2');
  }

  private maskIdentifier(id: string): string {
    return id.includes('@') ? this.maskEmail(id) : this.maskPhone(id);
  }

  private async isPasswordMethodLocked(identifier: string): Promise<boolean> {
    return (await this.redisCache.get(this.getPasswordLockKey(identifier))) !== null;
  }

  /** Returns true if the account is NOW locked (threshold reached this call) */
  private async incrementPasswordAttempts(identifier: string): Promise<boolean> {
    const key = this.getPasswordAttemptsKey(identifier);
    const attempts = await this.redisCache.incr(key);
    await this.redisCache.expire(
      key,
      Math.floor(this.LOCKOUT_DURATION_MS / 1000),
    );
    if (attempts >= this.MAX_OTP_ATTEMPTS) {
      await this.redisCache.set(
        this.getPasswordLockKey(identifier),
        JSON.stringify({ lockedAt: Date.now() }),
        'EX',
        Math.floor(this.LOCKOUT_DURATION_MS / 1000),
      );
      this.logSecurityEvent({
        eventType: SecurityEventType.ACCOUNT_LOCKED_PASSWORD,
        metadata: { identifier: this.maskIdentifier(identifier) },
        timestamp: new Date(),
      });
      return true;
    }
    return false;
  }

  private async resetPasswordAttempts(identifier: string): Promise<void> {
    await this.redisCache.del(this.getPasswordAttemptsKey(identifier));
    await this.redisCache.del(this.getPasswordLockKey(identifier));
  }

  private async isUserPrivileged(user: UserEntity): Promise<boolean> {
    const cached = this.privilegeCache.get(user.id);
    if (cached && Date.now() < cached.expires) return cached.value;

    let result = this.PRIVILEGED_BASE_ROLES.has(user.role as role_type);
    if (!result) {
      const [doctor, ownership, activeStaff] = await Promise.all([
        this.dataSource
          .getRepository(DoctorEntity)
          .findOne({ where: { userId: user.id } }),
        this.dataSource
          .getRepository(FacilityOwnershipEntity)
          .findOne({ where: { userId: user.id, isActive: true } }),
        this.dataSource
          .getRepository(ClinicStaffEntity)
          .findOne({ where: { userId: user.id, status: staff_status.ACTIVE } }),
      ]);
      result = !!(doctor || ownership || activeStaff);
    }
    this.privilegeCache.set(user.id, {
      value: result,
      expires: Date.now() + 5 * 60 * 1000,
    });
    return result;
  }

  private async issueChallenge(email: string): Promise<string> {
    const challengeId = randomUUID();
    await this.redisCache.set(
      this.getChallengeKey(challengeId),
      email,
      'EX',
      Math.floor(this.OTP_EXPIRY_MS / 1000),
    );
    return challengeId;
  }

  /**
   * Get cookie options with explicit path and security settings
   */
  private getCookieOptions(maxAge: number) {
    const isProduction =
      this.configService.get<string>('NODE_ENV') === 'production';
    const isRender = !!this.configService.get<string>('RENDER'); // Check if running on Render

    // In production (Render/Vercel/etc.), we always want Secure and potentially SameSite=None
    // for cross-domain API access (e.g., local frontend -> Render backend).
    const secure =
      isProduction ||
      isRender ||
      this.configService.get<boolean>('DB_SSL', false);

    return {
      httpOnly: true,
      secure: secure,
      // If secure is true, we can use 'none' for cross-domain support in dev
      sameSite: (secure ? 'none' : 'lax') as 'strict' | 'lax' | 'none',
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
    const method = loginDto.method ?? 'otp';
    const staySignedIn = loginDto.staySignedIn ?? false;
    const phone = loginDto.phoneNumber?.trim();
    const email = loginDto.email?.trim().toLowerCase();
    const firstName = loginDto.firstName?.trim();
    const lastName = loginDto.lastName?.trim();

    if (method === 'password') {
      const identifier = (email || phone || '').toLowerCase();
      if (!identifier) {
        throw new BadRequestException('Email ou numéro de téléphone requis');
      }

      // 1. Lockout check — BEFORE user lookup (prevents enumeration)
      if (await this.isPasswordMethodLocked(identifier)) {
        await bcrypt.compare('dummy', this.DUMMY_HASH);
        return res.status(429).json({
          code: 'PASSWORD_METHOD_LOCKED',
          message: 'Trop de tentatives. Utilisez un code OTP.',
        });
      }

      // 2. Find user with password and optional name matching
      const user = await this.userRepository
        .findOneByIdentifierAndNameWithPassword(identifier, firstName, lastName)
        .catch(() => null);

      if (!user) {
        const locked = await this.incrementPasswordAttempts(identifier);
        await bcrypt.compare('dummy', this.DUMMY_HASH);
        if (locked) {
          return res.status(429).json({
            code: 'PASSWORD_METHOD_LOCKED',
            message: 'Trop de tentatives. Utilisez un code OTP.',
          });
        }
        throw new BadRequestException('Invalid credentials');
      }

      // 3. isActive / invitation check
      if (!user.isActive && (user.invitationToken || user.invitationExpiresAt)) {
        throw new BadRequestException(
          "Votre compte n'est pas encore activé. Veuillez utiliser le lien d'invitation envoyé à votre email pour activer votre compte.",
        );
      }
      if (user.suspendedAt) {
      throw new ForbiddenException(
        "Ce compte a été suspendu par l'administration Shiffa. Contactez le support.",
      );
      }

      // 4. Check if user has set a password
      if (!user.passwordSetAt) {
        // No password set yet — return requiresOtp with challengeId
        const challengeId = await this.issueChallenge(user.email);
        return res.json({
          requiresOtp: true,
          maskedEmail: this.maskEmail(user.email),
          challengeId,
          otpReason: 'NO_PASSWORD',
        });
      }

      // 5. Verify password
      const valid = await bcrypt.compare(loginDto.password!, user.password!);
      if (!valid) {
        const locked = await this.incrementPasswordAttempts(identifier);
        this.logSecurityEvent({
          eventType: SecurityEventType.PASSWORD_LOGIN_FAILED,
          metadata: { identifier: this.maskIdentifier(identifier) },
          timestamp: new Date(),
        });
        if (locked) {
          return res.status(429).json({
            code: 'PASSWORD_METHOD_LOCKED',
            message: 'Trop de tentatives. Utilisez un code OTP.',
          });
        }
        throw new BadRequestException('Invalid credentials');
      }

      await this.resetPasswordAttempts(identifier);
      this.logSecurityEvent({
        eventType: SecurityEventType.PASSWORD_LOGIN_SUCCESS,
        userId: user.id,
        email: user.email,
        timestamp: new Date(),
      });
      return this.issueTokens(user, res, undefined, staySignedIn, 'password');
    }

    // OTP path (method='otp')
    const user =
      await this.userRepository.findOneByFirsNameAndLastNameAndPhone(
        firstName,
        lastName,
        phone,
      );
    if (!user) {
      this.logSecurityEvent({
        eventType: SecurityEventType.LOGIN_FAILED,
        email: phone,
        metadata: { reason: 'User not found' },
        timestamp: new Date(),
      });
      throw new BadRequestException('Invalid credentials');
    }
    if (!user.isActive && (user.invitationToken || user.invitationExpiresAt)) {
      throw new BadRequestException(
        "Votre compte n'est pas encore activé. Veuillez utiliser le lien d'invitation envoyé à votre email pour activer votre compte.",
      );
    }
    if (user.suspendedAt) {
    throw new ForbiddenException(
        "Ce compte a été suspendu par l'administration Shiffa. Contactez le support.",
      );
    }
    const userIdentifier = (
      user.email ||
      user.phoneNumber ||
      user.id
    ).toLowerCase();

    if (await this.isAccountLocked(userIdentifier)) {
      throw new BadRequestException(
        'Account is temporarily locked due to too many failed login attempts. Please try again in 15 minutes.',
      );
    }

    this.logSecurityEvent({
      eventType: SecurityEventType.LOGIN_ATTEMPT,
      userId: user.id,
      email: user.email || user.phoneNumber || phone,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      timestamp: new Date(),
    });

    const otp = await this.OtpService.generateOtp();
    this.logger.debug(`OTP ${otp} generated for user: ${userIdentifier}`);
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const expiresAt = new Date(Date.now() + this.OTP_EXPIRY_MS);
    await this.userRepository.update(user.id, {
      otp: hashedOtp,
      verificationExpiresAt: expiresAt,
    });
    await this.OtpService.sendOtpToAllChannels(user, otp, expiresAt);
    this.logSecurityEvent({
      eventType: SecurityEventType.OTP_SENT,
      userId: user.id,
      email: user.email || user.phoneNumber || phone,
      ipAddress: req.ip,
      timestamp: new Date(),
    });

    const challengeId = await this.issueChallenge(userIdentifier);
    return res.json({
      requiresOtp: true,
      maskedEmail: user.email
        ? this.maskEmail(user.email)
        : user.phoneNumber
          ? this.maskPhone(user.phoneNumber)
          : '',
      challengeId,
    });
  }

  async register(
    createUserDto: signUpDto,
    req: Request,
    res: Response,
  ): Promise<Response> {
    const {
      email,
      phoneNumber,
      firstName,
      lastName,
      bloodType,
      dateOfBirth,
      termsAccepted,
    } = createUserDto;

    if (!termsAccepted) {
      throw new BadRequestException(
        'You must accept the terms and conditions to create an account.',
      );
    }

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
      bloodType,
      dateOfBirth,
      termsAccepted: !!termsAccepted,
      role: role_type.PATIENT,
      otpHash: hashedOtp,
      expiresAt: expirationTime.getTime(),
      passwordHash: await bcrypt.hash(createUserDto.password, 12),
    };

    await this.redisCache.set(
      this.getSignupOtpKey(email),
      JSON.stringify(pendingPayload),
      'EX',
      Math.floor(this.OTP_EXPIRY_MS / 1000),
    );
    await this.OtpService.sendOtpToAllChannels(
      pendingPayload,
      otp,
      expirationTime,
    );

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

  /**
   * The Shiffa mobile app (header `x-shiffa-client: mobile`) cannot rely on httpOnly cookies,
   * so it also receives the tokens in the JSON body and sends the refresh token back in the
   * body. Browsers never send this header: the web keeps cookie-only tokens.
   */
  private isMobileClient(req: Request | undefined): boolean {
    return String(req?.headers?.['x-shiffa-client'] ?? '').toLowerCase() === 'mobile';
  }

  private readRefreshToken(req: Request): string | undefined {
    const fromCookie = req.cookies?.['refresh_token'];
    if (fromCookie) return fromCookie;
    if (this.isMobileClient(req)) {
      const fromBody = (req.body as any)?.refreshToken;
      if (typeof fromBody === 'string' && fromBody.length > 0) return fromBody;
    }
    return undefined;
  }

  private mobileTokens(
    res: Response,
    tokens: { accessToken: string; refreshToken?: string | null },
  ): Record<string, string> {
    if (!this.isMobileClient((res as any).req)) return {};
    const out: Record<string, string> = { accessToken: tokens.accessToken };
    if (tokens.refreshToken) out.refreshToken = tokens.refreshToken;
    return out;
  }

  async logout(req: Request, res: Response) {
    const refreshToken = this.readRefreshToken(req);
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

  private async issueTokens(
    user: UserEntity,
    res: Response,
    providedContext:
      | {
          facilityId: string;
          role: string;
          facilityType: string;
        }
      | undefined,
    staySignedIn: boolean,
    loginMethod: 'otp' | 'password' | 'carry',
    existingOtpVerifiedAt?: number,
  ): Promise<void> {
    // Suspended by the platform: no session of any kind (password, OTP, context switch).
    if (user.suspendedAt) {
      throw new ForbiddenException(
        "Ce compte a été suspendu par l'administration Shiffa. Contactez le support.",
      );
    }
    // Accounts created before every user had a patient profile get one at their next login.
    if (loginMethod !== 'carry') await ensurePatientProfile(this.dataSource.manager, user);
    this.touchLastSeen(user.id);
    const payload: any = {
      role: user.role,
      phoneNumber: user.phoneNumber,
      email: user.email,
      sub: user.id,
    };

    if (loginMethod === 'otp') {
      payload.otpVerifiedAt = Date.now();
    } else if (loginMethod === 'carry' && existingOtpVerifiedAt) {
      payload.otpVerifiedAt = existingOtpVerifiedAt;
    }
    // 'password' -> no otpVerifiedAt

    payload.staySignedIn = staySignedIn;

    const refreshExpiresIn = staySignedIn ? '30d' : '7d';
    const refreshMaxAge = staySignedIn
      ? 30 * 24 * 60 * 60 * 1000
      : 7 * 24 * 60 * 60 * 1000;

    // If context is provided (from selectContext), embed it directly
    const isPlatformAdmin =
      user.role === role_type.ADMIN || user.role === role_type.SUPER_ADMIN;
    if (providedContext) {
      payload.activeFacilityId = providedContext.facilityId;
      payload.activeRole = providedContext.role;
      payload.activeFacilityType = providedContext.facilityType;
    } else if (!isPlatformAdmin) {
      // Platform admins always sign in as themselves (the /Admin portal),
      // even when they also hold a staff/owner role in a facility.
      // Find all contexts
      const ownerships = await this.dataSource
        .getRepository(FacilityOwnershipEntity)
        .find({ where: { userId: user.id, isActive: true }, relations: ['clinic'] });
      const staffAssignments = await this.dataSource
        .getRepository(ClinicStaffEntity)
        .find({ where: { userId: user.id }, relations: ['roles', 'clinic'] });

      const contexts: any[] = [];
      ownerships.forEach((o) => {
        const facilityType = o.clinic?.facilityType;
        const ownerRole =
          facilityType === 'PHARMACY'
            ? 'PHARMACY_OWNER'
            : facilityType === 'LABORATORY'
              ? 'LAB_OWNER'
              : facilityType === 'RADIOLOGY'
                ? 'RADIOLOGY_OWNER'
                : 'CLINIC_OWNER';
        contexts.push({
          facilityId: o.clinicId,
          facilityType,
          role: ownerRole,
          clinic: o.clinic,
        });
      });
      staffAssignments.forEach((s) => {
        // Owner also listed as staff of his own facility: the owner context covers it.
        if (ownerships.some((o) => o.clinicId === s.clinicId)) return;
        if (s.roles && s.roles.length > 0) {
          s.roles.forEach((r) =>
            contexts.push({
              facilityId: s.clinicId,
              facilityType: s.clinic?.facilityType,
              role: r.role,
              clinic: s.clinic,
            }),
          );
        } else {
          contexts.push({
            facilityId: s.clinicId,
            facilityType: s.clinic?.facilityType,
            role: s.role,
            clinic: s.clinic,
          }); // fallback
        }
      });

      // Include Doctor context if user has a DoctorEntity with branch associations
      const doctorEntity = await this.dataSource
        .getRepository(DoctorEntity)
        .findOne({ where: { userId: user.id } });
      if (doctorEntity) {
        const doctorBranchAssocs = await this.dataSource.query(
          `SELECT dba.doctor_id, cb.clinic_id, c.name as clinic_name, c.facility_type
           FROM doctor_branch_associations dba
           JOIN clinic_branch cb ON cb.id = dba.branch_id
           JOIN clinic c ON c.id = cb.clinic_id
           WHERE dba.doctor_id = $1 AND dba."isActive" = true`,
          [doctorEntity.id],
        );
        const doctorClinicsSeen = new Set<string>();
        doctorBranchAssocs.forEach((row: any) => {
          if (!doctorClinicsSeen.has(row.clinic_id)) {
            doctorClinicsSeen.add(row.clinic_id);
            // Owner of this imaging center / lab and also its doctor: one context (the owner's).
            const ownerCtx = contexts.find(
              (c) => c.facilityId === row.clinic_id && ['RADIOLOGY_OWNER', 'LAB_OWNER', 'CLINIC_OWNER', 'HOSPITAL_OWNER'].includes(c.role),
            );
            if (ownerCtx) return;
            contexts.push({
              facilityId: row.clinic_id,
              facilityType: row.facility_type ?? 'CLINIC',
              role: 'DOCTOR',
              doctorId: doctorEntity.id,
              clinic: {
                id: row.clinic_id,
                name: row.clinic_name,
                facilityType: row.facility_type,
              },
            });
          }
        });
      }

      // Deduplicate contexts (in case of overlap)
      const uniqueContexts = Array.from(
        new Set(contexts.map((c) => JSON.stringify(c))),
      ).map((s) => JSON.parse(s));
      const uniqueRoles = Array.from(
        new Set(uniqueContexts.map((c: any) => c.role)),
      );

      // Several portals (e.g. doctor at a clinic and radiologist at an imaging center): the
      // user chooses, never "whichever context came first".
      const uniquePortals = Array.from(
        new Set(uniqueContexts.map((c: any) => `${c.role}:${c.facilityType ?? 'CLINIC'}`)),
      );
      if (uniqueRoles.length > 1 || uniquePortals.length > 1) {
        // Issue base token without context, frontend must call /select-context
        const accessToken = this.jwtService.sign(payload, {
          secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
          expiresIn: '15m',
        });
        const refreshToken = this.jwtService.sign(payload, {
          secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
          expiresIn: refreshExpiresIn,
        });
        await this.storeRefreshTokenForUser(user.id, refreshToken);
        res.cookie(
          'access_token',
          accessToken,
          this.getCookieOptions(15 * 60 * 1000),
        );
        res.cookie(
          'refresh_token',
          refreshToken,
          this.getCookieOptions(refreshMaxAge),
        );

        const { otp, verificationExpiresAt, ...safeUser } = user as any;
        res.json({
          user: safeUser,
          requiresContextSelection: true,
          contexts: uniqueContexts,
          ...this.mobileTokens(res, { accessToken, refreshToken }),
        });
        return;
      } else if (uniqueContexts.length === 1) {
        payload.activeFacilityId = uniqueContexts[0].facilityId;
        payload.activeRole = uniqueContexts[0].role;
        payload.activeFacilityType = uniqueContexts[0].facilityType;
      }
    }

    // Include entity-specific IDs in the payload for easier controller access
    if (user.role === role_type.DOCTOR || payload.activeRole === 'DOCTOR') {
      const doctor = await this.dataSource
        .getRepository(DoctorEntity)
        .findOne({ where: { userId: user.id } });
      if (doctor) payload.doctorId = doctor.id;
    }
    if (
      isOwnerRole(user.role) ||
      isOwnerRole(payload.activeRole) ||
      payload.activeRole === 'OWNER'
    ) {
      const owner = await this.clinicOwnerRepository.findOneById(user.id);
      if (owner) payload.ownerId = owner.id;
    }
    // Owner & doctor of this clinic: the owner session is also his doctor session (one portal).
    if (isOwnerRole(payload.activeRole)) {
      const actingDoctorId = await findActingDoctorId(this.dataSource, user.id, payload.activeFacilityId);
      if (actingDoctorId) {
        payload.doctorId = actingDoctorId;
        payload.actsAsDoctor = true;
      }
    }

    const accessToken = this.jwtService.sign(payload, {
      secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
      expiresIn: '15m',
    });
    const refreshToken = this.jwtService.sign(payload, {
      secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
      expiresIn: refreshExpiresIn,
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
      this.getCookieOptions(refreshMaxAge),
    );

    // Only return sanitized user data — tokens are in httpOnly cookies only
    const { otp, verificationExpiresAt, ...safeUser } = user as any;

    // Enrich with clinic/subscription for frontend UX
    const enrichedUser = await this.getUserFromToken(
      user.id,
      undefined,
      payload.activeFacilityId,
    );
    res.json({
      user: {
        ...enrichedUser,
        activeRole: payload.activeRole,
        activeFacilityId: payload.activeFacilityId,
        activeFacilityType: payload.activeFacilityType,
        // owner & doctor of this facility: same flags as /auth/myProfile, so the
        // doctor actions show right after the context is chosen
        actsAsDoctor: !!payload.actsAsDoctor,
        ...(payload.actsAsDoctor ? { doctorId: payload.doctorId } : {}),
      },
      requiresContextSelection: false,
      ...this.mobileTokens(res, { accessToken, refreshToken }),
    });
  }

  async selectContext(
    facilityId: string,
    role: string,
    req: Request,
    res: Response,
  ) {
    const userId = req.user?.sub;
    if (!userId) throw new UnauthorizedException('User not authenticated');

    const user = await this.userRepository.findOneById(userId);
    if (!user) throw new BadRequestException('User not found');

    // Personal health space: every account has a patient profile (no facility).
    if (role === 'PATIENT') {
      const profile = await ensurePatientProfile(this.dataSource.manager, user);
      if (!profile) throw new BadRequestException('Patient profile unavailable');
      const refresh = this.readRefreshToken(req);
      if (refresh) {
        await this.blacklistRefreshToken(refresh);
        await this.redisCache.srem(this.getRefreshTokenUserKey(userId), refresh);
      }
      return this.issueTokens(
        user,
        res,
        { facilityId: null as any, role: 'PATIENT', facilityType: null as any },
        req.user?.staySignedIn ?? false,
        'carry',
        req.user?.otpVerifiedAt,
      );
    }

    // Verify user has this context
    const ownership = await this.dataSource
      .getRepository(FacilityOwnershipEntity)
      .findOne({
        where: { userId, clinicId: facilityId },
        relations: ['clinic'],
      });
    const staffAssignment = await this.dataSource
      .getRepository(ClinicStaffEntity)
      .findOne({
        where: { userId, clinicId: facilityId },
        relations: ['roles', 'clinic'],
      });
    const doctorAssignment = await this.dataSource
      .getRepository(DoctorEntity)
      .findOne({ where: { userId } });

    let hasContext = false;
    let facilityType = '';

    const ownerRoles = [
      'CLINIC_OWNER',
      'PHARMACY_OWNER',
      'LAB_OWNER',
      'RADIOLOGY_OWNER',
      'HOSPITAL_OWNER',
      'OWNER',
    ];
    if (ownerRoles.includes(role)) {
      if (ownership) {
        hasContext = true;
        facilityType = ownership.clinic?.facilityType;
      } else {
        // Fallback: check if clinic is owned via ClinicOwnerEntity
        const ownerCheck = await this.dataSource.query(
          `SELECT c.id, c.facility_type FROM clinic c
           JOIN clinic_owner co ON co.id = c.owner_id
           WHERE co.user_id = $1 AND c.id = $2 LIMIT 1`,
          [userId, facilityId],
        );
        if (ownerCheck.length > 0) {
          hasContext = true;
          facilityType = ownerCheck[0].facility_type ?? 'CLINIC';
        }
      }
    } else if (role === 'DOCTOR' && doctorAssignment) {
      if (ownership && ['CLINIC', 'HOSPITAL'].includes(ownership.clinic?.facilityType)) {
        hasContext = true;
        facilityType = ownership.clinic?.facilityType ?? 'CLINIC';
      } else {
        // Check if clinic is owned via ClinicOwnerEntity
        const ownerCheck = await this.dataSource.query(
          `SELECT c.id, c.facility_type FROM clinic c
           JOIN clinic_owner co ON co.id = c.owner_id
           WHERE co.user_id = $1 AND c.id = $2 AND (c.facility_type = 'CLINIC' OR c.facility_type = 'HOSPITAL' OR c.facility_type IS NULL) LIMIT 1`,
          [userId, facilityId],
        );
        if (ownerCheck.length > 0) {
          hasContext = true;
          facilityType = ownerCheck[0].facility_type ?? 'CLINIC';
        } else {
          // Verify this doctor is associated with this facility via branch associations
          const branchAssoc = await this.dataSource.query(
            `SELECT dba.id FROM doctor_branch_associations dba
             JOIN clinic_branch cb ON cb.id = dba.branch_id
             WHERE dba.doctor_id = $1 AND cb.clinic_id = $2 AND dba."isActive" = true LIMIT 1`,
            [doctorAssignment.id, facilityId],
          );
          if (branchAssoc.length > 0) {
            hasContext = true;
            const clinicEntity = await this.dataSource.query(
              `SELECT "facility_type" FROM clinic WHERE id = $1 LIMIT 1`,
              [facilityId],
            );
            facilityType = clinicEntity[0]?.facility_type ?? 'CLINIC';
          }
        }
      }
    } else if (staffAssignment) {
      if (
        staffAssignment.roles &&
        staffAssignment.roles.some((r) => r.role === role)
      ) {
        hasContext = true;
        facilityType = staffAssignment.clinic?.facilityType;
      } else if (staffAssignment.role === role) {
        hasContext = true; // Fallback
        facilityType = staffAssignment.clinic?.facilityType;
      }
    }

    if (!hasContext) {
      throw new UnauthorizedException(
        'User does not have the specified role at this facility',
      );
    }

    // Blacklist current refresh token so it's not usable anymore (we will issue a new one with context)
    const currentRefreshToken = this.readRefreshToken(req);
    if (currentRefreshToken) {
      await this.blacklistRefreshToken(currentRefreshToken);
      const userTokenKey = this.getRefreshTokenUserKey(userId);
      await this.redisCache.srem(userTokenKey, currentRefreshToken);
    }

    return this.issueTokens(
      user,
      res,
      { facilityId, role, facilityType },
      req.user?.staySignedIn ?? false,
      'carry',
      req.user?.otpVerifiedAt,
    );
  }

  /**
   * "Last seen" (user.lastLogin): stamped at every login, context switch and token
   * refresh, at most once every 5 minutes per user. Never blocks the auth flow.
   */
  private touchLastSeen(userId: string): void {
    if (!userId) return;
    this.dataSource
      .query(
        `UPDATE "user" SET "lastLogin" = now()
          WHERE id = $1 AND ("lastLogin" IS NULL OR "lastLogin" < now() - interval '5 minutes')`,
        [userId],
      )
      .catch((e) => this.logger.warn(`lastLogin update failed: ${e?.message}`));
  }

  async refreshToken(req: Request, res: Response) {
    const refreshToken = this.readRefreshToken(req);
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
    if (user.suspendedAt) {
      throw new UnauthorizedException('Account suspended');
    }
    this.touchLastSeen(user.id);

    const staySignedIn = payload.staySignedIn ?? false;
    const userPayload: any = {
      phoneNumber: user.phoneNumber,
      sub: user.id,
      role: user.role,
      staySignedIn,
    };
    if (user.role === role_type.DOCTOR || payload.activeRole === 'DOCTOR') {
      const doctor = await this.dataSource
        .getRepository(DoctorEntity)
        .findOne({ where: { userId: user.id } });
      if (doctor) userPayload.doctorId = doctor.id;
    }
    if (isOwnerRole(user.role) || isOwnerRole(payload.activeRole)) {
      const owner = await this.clinicOwnerRepository.findOneById(user.id);
      if (owner) userPayload.ownerId = owner.id;
    }
    // Owner & doctor: re-checked at every refresh (an unlinked doctor stops acting at once).
    if (isOwnerRole(payload.activeRole)) {
      const actingDoctorId = await findActingDoctorId(this.dataSource, user.id, payload.activeFacilityId);
      if (actingDoctorId) {
        userPayload.doctorId = actingDoctorId;
        userPayload.actsAsDoctor = true;
      }
    }

    // The personal health space (activeRole PATIENT, no facility) must survive a refresh too.
    if (payload.activeFacilityId || payload.activeRole) {
      userPayload.activeFacilityId = payload.activeFacilityId;
      userPayload.activeRole = payload.activeRole;
      userPayload.activeFacilityType = payload.activeFacilityType;
    }

    const accessToken = this.jwtService.sign(userPayload, {
      secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
      expiresIn: '15m',
    });

    const refreshTokenExpiresIn = Math.floor(payload.exp - Date.now() / 1000);
    let newRefreshToken: string | null = null;

    // Rotate refresh token if it expires in less than 24 hours
    if (refreshTokenExpiresIn < 60 * 60 * 24) {
      // Blacklist the old refresh token
      await this.blacklistRefreshToken(refreshToken);

      const newRefreshExpiresIn = staySignedIn ? '30d' : '7d';
      const newRefreshMaxAge = staySignedIn
        ? 30 * 24 * 60 * 60 * 1000
        : 7 * 24 * 60 * 60 * 1000;

      // Generate new refresh token
      newRefreshToken = this.jwtService.sign(userPayload, {
        secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
        expiresIn: newRefreshExpiresIn,
      });

      // Store new token and remove old one from user's token set
      await this.storeRefreshTokenForUser(user.id, newRefreshToken);
      const userTokenKey = this.getRefreshTokenUserKey(user.id);
      await this.redisCache.srem(userTokenKey, refreshToken);

      res.cookie(
        'refresh_token',
        newRefreshToken,
        this.getCookieOptions(newRefreshMaxAge),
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

    return res.json({
      message: 'Token refreshed',
      ...this.mobileTokens(res, { accessToken, refreshToken: newRefreshToken }),
    });
  }

  /**
   * @param activeFacilityId facility the session works in (from the signed JWT):
   *        its subscription and plan are the ones returned.
   */
  async getUserFromToken(
    id: string,
    providedBranchId?: string,
    activeFacilityId?: string | null,
  ) {
    const user = await this.userRepository.findOneById(id);
    if (!user) {
      throw new BadRequestException('User not found');
    }

    const { otp, verificationExpiresAt, ...safeUser } = user as any;

    // 1. Load active staff records (global user role may not match clinic staff role).
    let permissions: string[] = [];
    let effectiveRole = user.role;
    let activeStaffRecords: ClinicStaffEntity[] = [];

    // Owner of the facility this session works in — also when the account was
    // approved as owner while it was a patient/doctor (user.role unchanged).
    const ownsActiveFacility =
      user.role === role_type.CLINIC_OWNER ||
      (!!activeFacilityId &&
        (await findOwnerRoles(this.dataSource, user.id, activeFacilityId)).size > 0);
    if (ownsActiveFacility) {
      permissions = Object.values(staff_permission);
    } else {
      const staffRecords = await this.clinicStaffRepo.find({
        where: { userId: id },
        relations: ['customRole'],
      });
      activeStaffRecords = staffRecords.filter(
        (s) => s.status === staff_status.ACTIVE,
      );
      if (activeStaffRecords.length > 0) {
        const permsSet = new Set<string>();
        for (const s of activeStaffRecords) {
          for (const p of getEffectiveStaffPermissions(s)) permsSet.add(p);
        }
        permissions = Array.from(permsSet);
      }
    }

    this.logger.debug(
      `[auth] Resolving clinic context for user ${id} (Role: ${user.role})`,
    );
    const context =
      await this.subscriptionService.resolveClinicIdAndSubscription(
        activeFacilityId ?? null,
        providedBranchId,
        null,
        user,
      );

    const isPlatformAdminUser =
      user.role === role_type.ADMIN || user.role === role_type.SUPER_ADMIN;
    if (activeStaffRecords.length > 0 && !isPlatformAdminUser) {
      const contextStaff = context.clinicId
        ? activeStaffRecords.find((s) => s.clinicId === context.clinicId)
        : null;
      const primaryStaff = contextStaff ?? activeStaffRecords[0];
      effectiveRole = primaryStaff.role as unknown as role_type;
      // Permissions are those given at THIS facility, not the union of every facility
      // the person works at (what a lab gave must not open pages at a clinic).
      if (contextStaff && !ownsActiveFacility) {
        permissions = getEffectiveStaffPermissions(contextStaff);
      }

      const protectedRoles = new Set([
        role_type.CLINIC_OWNER,
        role_type.DOCTOR,
        role_type.SUPER_ADMIN,
        role_type.ADMIN,
        role_type.PHARMACY_OWNER,
        role_type.LAB_OWNER,
      ]);
      if (
        !protectedRoles.has(user.role) &&
        effectiveRole !== user.role &&
        PROMOTABLE_STAFF_ROLES.has(effectiveRole as string)
      ) {
        await this.userRepository.update(user.id, { role: effectiveRole });
      }
    }

    let clinicData = null;
    if (context.clinicId) {
      clinicData = await this.getClinicSubscriptionData(context.clinicId);
      this.logger.debug(
        `[auth] Clinic subscription data found: ${clinicData?.subscription ? 'YES' : 'NO'} (Plan: ${clinicData?.subscription?.plan?.tier})`,
      );
    } else {
      this.logger.warn(`[auth] No clinicId resolved for user ${id}`);
    }

    const staffRoleValues = ALL_CLINIC_ROLES.map((r) => r as string);
    if (
      (staffRoleValues.includes(effectiveRole as string) || ownsActiveFacility) &&
      clinicData?.subscription?.plan?.features
    ) {
      permissions = filterPermissionsByPlan(
        permissions as staff_permission[],
        clinicData.subscription.plan.features,
      );
    }

    // For Clinic Owners, fetch their account limits (maxClinics)
    let maxClinics = 1;
    if (ownsActiveFacility || isOwnerRole(user.role)) {
      const owner = await this.dataSource
        .getRepository(ClinicOwnerEntity)
        .findOne({
          where: { userId: user.id },
        });
      if (owner) maxClinics = owner.maxClinics;
    }

    let doctorId = null;
    let specialization = null;
    if (
      user.role === role_type.DOCTOR ||
      user.role === role_type.CLINIC_OWNER ||
      ownsActiveFacility
    ) {
      const doctor = await this.dataSource
        .getRepository(DoctorEntity)
        .findOne({ where: { userId: user.id } });
      if (doctor) {
        doctorId = doctor.id;
        specialization = doctor.specialization;
      }
    }

    const isPrivileged = await this.isUserPrivileged(user);

    return {
      ...safeUser,
      role: effectiveRole,
      permissions,
      maxClinics,
      doctorId,
      doctorSpecialization: specialization,
      clinic: clinicData,
      subscription: clinicData?.subscription,
      hasPassword: !!user.passwordSetAt,
      canUsePassword: true,
    };
  }

  private async getClinicSubscriptionData(clinicId: string) {
    const repo = this.dataSource.getRepository(ClinicSubscriptionEntity);
    // A department works under its parent facility's subscription.
    const subscription =
      (await repo.findOne({ where: { clinicId }, relations: ['plan'] })) ??
      (await repo.findOne({
        where: { clinicId: await this.subscriptionService.billingRootOf(clinicId) },
        relations: ['plan'],
      }));
    const effective = subscription?.plan
      ? await this.subscriptionService
          .resolveEffectivePlan(clinicId, false)
          .catch(() => null)
      : null;

    return {
      id: clinicId,
      subscription: subscription
        ? {
            status: subscription.status,
            trialEndsAt: subscription.trialEndsAt,
            endDate: subscription.endDate,
            gracePeriodDays: subscription.gracePeriodDays,
            // Effective plan = base plan + this facility's custom terms
            // (clinic_plan_override), same as the backend checks use.
            plan: subscription.plan
              ? {
                  tier: subscription.plan.tier,
                  name: subscription.plan.name,
                  features: effective?.features ?? subscription.plan.features,
                  maxDoctors: effective?.maxDoctors ?? subscription.plan.maxDoctors,
                  maxBranches: effective?.maxBranches ?? subscription.plan.maxBranches,
                  hasCustomTerms: !!effective?.hasOverride,
                }
              : null,
          }
        : null,
    };
  }

  async getProfileOfUser(id: string) {
    return this.getUserFromToken(id);
  }

  async getAllUsers() {
    return await this.userRepository.findAll();
  }

  async deleteUser(id: string) {
    await this.userRepository.delete(id);
  }

  async verifyOtp(verifyOtpDto: VerifyOtpDto, req: Request, res: Response) {
    let email: string;

    if (verifyOtpDto.challengeId) {
      const cached = await this.redisCache.get(
        this.getChallengeKey(verifyOtpDto.challengeId),
      );
      if (!cached) {
        throw new OTPExpiredException('OTP challenge expired or invalid.');
      }
      email = cached;
      // Deleted only once the code is correct (see below): a typo or a double
      // submit must not burn the challenge. Guessing stays limited by the
      // OTP-attempt lockout.
    } else if (verifyOtpDto.email) {
      email = verifyOtpDto.email.toLowerCase();
    } else {
      throw new BadRequestException('Either email or challengeId is required.');
    }

    const normalizedEmail = email.toLowerCase();
    const staySignedIn = verifyOtpDto.staySignedIn ?? false;
    const { otp } = verifyOtpDto;

    if (await this.isAccountLocked(normalizedEmail)) {
      throw new BadRequestException('Account is temporarily locked.');
    }

    let existingUser =
      await this.userRepository.findByEmailOrPhone(normalizedEmail);
    if (!existingUser && normalizedEmail.length === 36) {
      existingUser = await this.userRepository.findOneById(normalizedEmail);
    }
    if (existingUser) {
      try {
        await this.OtpService.VerifyOtp(
          { email: normalizedEmail, otp } as any,
          res,
        );
      } catch (err) {
        await this.incrementOtpAttempts(normalizedEmail);
        throw err;
      }
      await this.resetOtpAttempts(normalizedEmail);
      if (verifyOtpDto.challengeId) {
        await this.redisCache.del(this.getChallengeKey(verifyOtpDto.challengeId)); // single-use
      }
      this.logSecurityEvent({
        eventType: SecurityEventType.LOGIN_SUCCESS,
        userId: existingUser.id,
        email: normalizedEmail,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        timestamp: new Date(),
      });
      await this.issueTokens(existingUser, res, undefined, staySignedIn, 'otp');
      return;
    }

    const pendingRaw = await this.redisCache.get(
      this.getSignupOtpKey(normalizedEmail),
    );
    if (!pendingRaw)
      throw new OTPExpiredException('OTP has expired or is invalid.');

    const pending = JSON.parse(pendingRaw);
    const isValidOtp = await bcrypt.compare(String(otp), pending.otpHash);
    if (!isValidOtp) {
      await this.incrementOtpAttempts(normalizedEmail);
      throw new InvalidOTPException('Invalid OTP.');
    }

    await this.resetOtpAttempts(normalizedEmail);
    if (verifyOtpDto.challengeId) {
      await this.redisCache.del(this.getChallengeKey(verifyOtpDto.challengeId));
    }
    const user = await this.userRepository.create({
      firstName: pending.firstName,
      lastName: pending.lastName,
      email: pending.email,
      role: pending.role ?? role_type.PATIENT,
      phoneNumber: pending.phoneNumber,
      otp: null,
      password: pending.passwordHash ?? null,
      passwordSetAt: pending.passwordHash ? new Date() : null,
    });

    if (user.role === role_type.PATIENT) {
      try {
        const now = new Date();
        // Initial consent period: 5 years. Renewals add 5 years each time.
        const consentExpiry = new Date(now);
        consentExpiry.setFullYear(consentExpiry.getFullYear() + 5);
        await this.patientRepository.createPatient({
          userId: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
          bloodType: pending.bloodType,
          dateOfBirth: pending.dateOfBirth,
          termsAcceptedAt: pending.termsAccepted ? now : null,
          dataConsentExpiresAt: pending.termsAccepted ? consentExpiry : null,
        } as any);
      } catch {}
    } else {
      // Doctors, staff and owners have a patient profile too
      await ensurePatientProfile(this.dataSource.manager, user);
    }

    user.isEmailVerified = true;
    await this.userRepository.save(user);
    await this.redisCache.del(this.getSignupOtpKey(normalizedEmail));
    await this.issueTokens(user, res, undefined, staySignedIn, 'otp');
  }

  async restoreAccount(
    dto: RestoreAccountDto,
    req: Request,
    res: Response,
  ) {
    const normalizedEmail = dto.email?.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new BadRequestException('Email is required');
    }

    if (await this.isAccountLocked(normalizedEmail)) {
      return res.status(200).json({
        message:
          'Si un compte est associé à cette adresse e-mail, un code de récupération y a été envoyé.',
        maskedEmail: this.maskEmail(normalizedEmail),
      });
    }

    const user = await this.userRepository.findOneByEmail(normalizedEmail);

    if (user && user.isActive !== false) {
      const otp = await this.OtpService.generateOtp();
      const hashedOtp = await bcrypt.hash(String(otp), 10);
      const expirationTime = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

      await this.redisCache.set(
        this.getRestoreOtpKey(normalizedEmail),
        JSON.stringify({
          userId: user.id,
          email: normalizedEmail,
          otpHash: hashedOtp,
          expiresAt: expirationTime.getTime(),
        }),
        'EX',
        600,
      );

      const toName =
        [user.firstName, user.lastName].filter(Boolean).join(' ') ||
        'Utilisateur';
      await this.OtpService.sendEmailOtp(
        normalizedEmail,
        otp,
        toName,
        expirationTime,
      );

      this.logSecurityEvent({
        eventType: SecurityEventType.OTP_SENT,
        userId: user.id,
        email: normalizedEmail,
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
        metadata: { action: 'restore_account' },
        timestamp: new Date(),
      });
    } else {
      // Constant-time compare to mitigate timing-based enumeration attacks
      await bcrypt.compare('dummy', this.DUMMY_HASH);
    }

    return res.status(200).json({
      message:
        'Si un compte est associé à cette adresse e-mail, un code de récupération y a été envoyé.',
      maskedEmail: this.maskEmail(normalizedEmail),
    });
  }

  async verifyRestoreOtp(
    dto: VerifyRestoreOtpDto,
    req: Request,
    res: Response,
  ) {
    const normalizedEmail = dto.email?.trim().toLowerCase();
    if (!normalizedEmail) {
      throw new BadRequestException('Email is required');
    }

    if (await this.isAccountLocked(normalizedEmail)) {
      throw new BadRequestException(
        'Compte temporairement bloqué. Veuillez réessayer plus tard.',
      );
    }

    const cachedRaw = await this.redisCache.get(
      this.getRestoreOtpKey(normalizedEmail),
    );
    if (!cachedRaw) {
      throw new OTPExpiredException(
        'Le code de récupération a expiré ou est invalide.',
      );
    }

    const cached = JSON.parse(cachedRaw);
    const isValidOtp = await bcrypt.compare(String(dto.otp), cached.otpHash);

    if (!isValidOtp) {
      await this.incrementOtpAttempts(normalizedEmail);
      throw new InvalidOTPException('Code de vérification invalide.');
    }

    await this.redisCache.del(this.getRestoreOtpKey(normalizedEmail));
    await this.resetOtpAttempts(normalizedEmail);

    const user = await this.userRepository.findOneByEmail(normalizedEmail);
    if (!user) {
      throw new UserNotFoundException();
    }

    if (!user.isActive && (user.invitationToken || user.invitationExpiresAt)) {
      throw new BadRequestException("Votre compte n'est pas encore activé.");
    }
    if (user.suspendedAt) {
    throw new ForbiddenException(
        "Ce compte a été suspendu par l'administration Shiffa. Contactez le support.",
      );
    }

    this.logSecurityEvent({
      eventType: SecurityEventType.LOGIN_SUCCESS,
      userId: user.id,
      email: normalizedEmail,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      metadata: { action: 'restore_account' },
      timestamp: new Date(),
    });

    return await this.issueTokens(user, res, undefined, false, 'otp');
  }

  async findEmail(dto: FindEmailDto, req: Request, res: Response) {
    const phone = dto.phoneNumber?.trim();
    const firstName = dto.firstName?.trim();
    const lastName = dto.lastName?.trim();

    if (!phone) {
      throw new BadRequestException('Phone number is required');
    }

    let user: UserEntity | null = null;
    if (firstName && lastName) {
      user = await this.userRepository.findOneByFirsNameAndLastNameAndPhone(
        firstName,
        lastName,
        phone,
      );
    } else {
      user = await this.userRepository
        .findOneByphoneNumber(phone)
        .catch(() => null);
    }

    if (user && user.email) {
      return res.status(200).json({
        found: true,
        maskedEmail: this.maskEmail(user.email),
        phone: this.maskPhone(phone),
      });
    }

    // Constant-time compare to mitigate enumeration
    await bcrypt.compare('dummy', this.DUMMY_HASH);

    return res.status(200).json({
      found: false,
      message: 'Aucun compte associé à ces coordonnées.',
    });
  }

  async findPhone(dto: FindPhoneDto, req: Request, res: Response) {
    const email = dto.email?.trim().toLowerCase();
    const firstName = dto.firstName?.trim();
    const lastName = dto.lastName?.trim();

    if (!email) {
      throw new BadRequestException('Email is required');
    }

    let user: UserEntity | null = null;
    if (firstName && lastName) {
      user = await this.userRepository.findOneByFirstNameAndLastNameAndEmail(
        firstName,
        lastName,
        email,
      );
    } else {
      user = await this.userRepository
        .findOneByEmail(email)
        .catch(() => null);
    }

    if (user && user.phoneNumber) {
      return res.status(200).json({
        found: true,
        maskedPhone: this.maskPhone(user.phoneNumber),
        email: this.maskEmail(email),
      });
    }

    // Constant-time compare to mitigate enumeration
    await bcrypt.compare('dummy', this.DUMMY_HASH);

    return res.status(200).json({
      found: false,
      message: 'Aucun compte associé à ces coordonnées.',
    });
  }

  // ─────────────────────────────────────────────────────────────
  // 1. RECOVER EMAIL FLOW (Forgot Email -> Change email using phone OTP)
  // ─────────────────────────────────────────────────────────────
  async requestRecoverEmailOtp(
    dto: RecoverEmailRequestDto,
    req: Request,
    res: Response,
  ) {
    const phone = dto.phoneNumber?.trim();
    const firstName = dto.firstName?.trim();
    const lastName = dto.lastName?.trim();

    if (!phone) {
      throw new BadRequestException('Numéro de téléphone requis.');
    }

    let user: UserEntity | null = null;
    if (firstName && lastName) {
      user = await this.userRepository.findOneByFirsNameAndLastNameAndPhone(
        firstName,
        lastName,
        phone,
      );
    } else {
      user = await this.userRepository
        .findOneByphoneNumber(phone)
        .catch(() => null);
    }

    if (!user) {
      // Mitigate timing enumeration
      await bcrypt.compare('dummy', this.DUMMY_HASH);
      throw new UserNotFoundException(
        'Aucun compte associé à ce numéro de téléphone.',
      );
    }

    const otp = await this.OtpService.generateOtp();
    this.logger.log(`Recover email OTP generated for phone ${phone}: ${otp}`);
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const expirationTime = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    const redisKey = `recover:email:${phone}`;
    await this.redisCache.set(
      redisKey,
      JSON.stringify({
        userId: user.id,
        phoneNumber: phone,
        otpHash: hashedOtp,
        expiresAt: expirationTime.getTime(),
      }),
      'EX',
      600,
    );

    await this.OtpService.sendSmsOtp(phone, otp);

    this.logSecurityEvent({
      eventType: SecurityEventType.OTP_SENT,
      userId: user.id,
      email: user.email,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      metadata: { action: 'recover_email_request_otp', phone },
      timestamp: new Date(),
    });

    return res.status(200).json({
      message: 'Code de récupération envoyé par SMS.',
      maskedPhone: this.maskPhone(phone),
      phoneNumber: phone,
    });
  }

  async confirmRecoverEmail(
    dto: RecoverEmailConfirmDto,
    req: Request,
    res: Response,
  ) {
    const phone = dto.phoneNumber?.trim();
    const newEmail = dto.newEmail?.trim().toLowerCase();
    const otp = dto.otp?.trim();

    if (!phone || !newEmail || !otp) {
      throw new BadRequestException('Tous les champs sont requis.');
    }

    const redisKey = `recover:email:${phone}`;
    const cachedRaw = await this.redisCache.get(redisKey);
    if (!cachedRaw) {
      throw new OTPExpiredException(
        'Le code de vérification a expiré ou est invalide.',
      );
    }

    const cached = JSON.parse(cachedRaw);
    const isValidOtp = await bcrypt.compare(String(otp), cached.otpHash);

    if (!isValidOtp) {
      await this.failOtpChallenge(redisKey);
      throw new InvalidOTPException('Code de vérification invalide.');
    }

    // Check if new email is already in use by another user
    const existingUser = await this.userRepository.findOneByEmail(newEmail);
    if (existingUser && existingUser.id !== cached.userId) {
      throw new BadRequestException(
        'Cette nouvelle adresse e-mail est déjà utilisée.',
      );
    }

    const user = await this.userRepository.findOneById(cached.userId);
    if (!user) {
      throw new UserNotFoundException('Utilisateur introuvable.');
    }

    user.email = newEmail;
    user.isEmailVerified = true;
    await this.userRepository.save(user);

    await this.redisCache.del(redisKey);

    this.logSecurityEvent({
      eventType: SecurityEventType.LOGIN_SUCCESS,
      userId: user.id,
      email: newEmail,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      metadata: { action: 'recover_email_confirmed', newEmail },
      timestamp: new Date(),
    });

    return await this.issueTokens(user, res, undefined, false, 'otp');
  }

  // ─────────────────────────────────────────────────────────────
  // 2. RECOVER PHONE FLOW (Forgot Phone -> Change phone using email OTP)
  // ─────────────────────────────────────────────────────────────
  async requestRecoverPhoneOtp(
    dto: RecoverPhoneRequestDto,
    req: Request,
    res: Response,
  ) {
    const email = dto.email?.trim().toLowerCase();
    const firstName = dto.firstName?.trim();
    const lastName = dto.lastName?.trim();

    if (!email) {
      throw new BadRequestException('Adresse e-mail requise.');
    }

    let user: UserEntity | null = null;
    if (firstName && lastName) {
      user = await this.userRepository.findOneByFirstNameAndLastNameAndEmail(
        firstName,
        lastName,
        email,
      );
    } else {
      user = await this.userRepository
        .findOneByEmail(email)
        .catch(() => null);
    }

    if (!user) {
      await bcrypt.compare('dummy', this.DUMMY_HASH);
      throw new UserNotFoundException(
        'Aucun compte associé à cette adresse e-mail.',
      );
    }

    const otp = await this.OtpService.generateOtp();
    this.logger.log(`Recover phone OTP generated for email ${email}: ${otp}`);
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const expirationTime = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    const redisKey = `recover:phone:${email}`;
    await this.redisCache.set(
      redisKey,
      JSON.stringify({
        userId: user.id,
        email,
        otpHash: hashedOtp,
        expiresAt: expirationTime.getTime(),
      }),
      'EX',
      600,
    );

    const toName =
      [user.firstName, user.lastName].filter(Boolean).join(' ') ||
      'Utilisateur';
    await this.OtpService.sendEmailOtp(
      email,
      otp,
      toName,
      expirationTime,
    );

    this.logSecurityEvent({
      eventType: SecurityEventType.OTP_SENT,
      userId: user.id,
      email,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      metadata: { action: 'recover_phone_request_otp', email },
      timestamp: new Date(),
    });

    return res.status(200).json({
      message: 'Code de récupération envoyé par e-mail.',
      maskedEmail: this.maskEmail(email),
      email,
    });
  }

  async confirmRecoverPhone(
    dto: RecoverPhoneConfirmDto,
    req: Request,
    res: Response,
  ) {
    const email = dto.email?.trim().toLowerCase();
    const newPhone = dto.newPhoneNumber?.trim();
    const otp = dto.otp?.trim();

    if (!email || !newPhone || !otp) {
      throw new BadRequestException('Tous les champs sont requis.');
    }

    const redisKey = `recover:phone:${email}`;
    const cachedRaw = await this.redisCache.get(redisKey);
    if (!cachedRaw) {
      throw new OTPExpiredException(
        'Le code de vérification a expiré ou est invalide.',
      );
    }

    const cached = JSON.parse(cachedRaw);
    const isValidOtp = await bcrypt.compare(String(otp), cached.otpHash);

    if (!isValidOtp) {
      await this.failOtpChallenge(redisKey);
      throw new InvalidOTPException('Code de vérification invalide.');
    }

    // Check if new phone is already in use by another user
    const existingUser = await this.userRepository
      .findOneByphoneNumber(newPhone)
      .catch(() => null);
    if (existingUser && existingUser.id !== cached.userId) {
      throw new BadRequestException(
        'Ce nouveau numéro de téléphone est déjà associé à un autre compte.',
      );
    }

    const user = await this.userRepository.findOneById(cached.userId);
    if (!user) {
      throw new UserNotFoundException('Utilisateur introuvable.');
    }

    user.phoneNumber = newPhone;
    user.isPhoneVerified = true;
    await this.userRepository.save(user);

    await this.redisCache.del(redisKey);

    this.logSecurityEvent({
      eventType: SecurityEventType.LOGIN_SUCCESS,
      userId: user.id,
      email: user.email,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      metadata: { action: 'recover_phone_confirmed', newPhone },
      timestamp: new Date(),
    });

    return await this.issueTokens(user, res, undefined, false, 'otp');
  }

  // ─────────────────────────────────────────────────────────────
  // 3. RESET PASSWORD FLOW (Forgot Password -> Reset via Email or Phone OTP)
  // ─────────────────────────────────────────────────────────────
  async requestResetPasswordOtp(
    dto: ResetPasswordRequestDto,
    req: Request,
    res: Response,
  ) {
    const channel = dto.channel;
    const identifier = dto.identifier?.trim();

    if (!identifier) {
      throw new BadRequestException('Identifiant requis.');
    }

    let user: UserEntity | null = null;
    let normalizedTarget = '';

    if (channel === 'phone') {
      const normalized = normalizeAlgerianPhone(identifier);
      if (!normalized) {
        throw new BadRequestException('Numéro de téléphone algérien invalide.');
      }
      normalizedTarget = normalized;
      user = await this.userRepository
        .findOneByphoneNumber(normalizedTarget)
        .catch(() => null);
    } else {
      normalizedTarget = identifier.toLowerCase();
      user = await this.userRepository.findOneByEmail(normalizedTarget);
    }

    if (!user) {
      await bcrypt.compare('dummy', this.DUMMY_HASH);
      throw new UserNotFoundException(
        channel === 'phone'
          ? 'Aucun compte associé à ce numéro de téléphone.'
          : 'Aucun compte associé à cette adresse e-mail.',
      );
    }

    const otp = await this.OtpService.generateOtp();
    this.logger.log(`Reset password OTP generated for ${channel} ${normalizedTarget}: ${otp}`);
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const expirationTime = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    const redisKey = `reset:pwd:${channel}:${normalizedTarget}`;
    await this.redisCache.set(
      redisKey,
      JSON.stringify({
        userId: user.id,
        identifier: normalizedTarget,
        channel,
        otpHash: hashedOtp,
        expiresAt: expirationTime.getTime(),
      }),
      'EX',
      600,
    );

    if (channel === 'phone') {
      await this.OtpService.sendSmsOtp(normalizedTarget, otp);
    } else {
      const toName =
        [user.firstName, user.lastName].filter(Boolean).join(' ') ||
        'Utilisateur';
      await this.OtpService.sendEmailOtp(
        normalizedTarget,
        otp,
        toName,
        expirationTime,
      );
    }

    this.logSecurityEvent({
      eventType: SecurityEventType.OTP_SENT,
      userId: user.id,
      email: user.email,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      metadata: { action: 'reset_password_request_otp', channel, normalizedTarget },
      timestamp: new Date(),
    });

    const maskedTarget =
      channel === 'phone'
        ? this.maskPhone(normalizedTarget)
        : this.maskEmail(normalizedTarget);

    return res.status(200).json({
      message: `Code OTP envoyé avec succès par ${channel === 'phone' ? 'SMS' : 'e-mail'}.`,
      maskedTarget,
      channel,
      identifier: normalizedTarget,
    });
  }

  async confirmResetPassword(
    dto: ResetPasswordConfirmDto,
    req: Request,
    res: Response,
  ) {
    const channel = dto.channel;
    const otp = dto.otp?.trim();
    const newPassword = dto.newPassword;
    const identifier = dto.identifier?.trim();

    if (!identifier || !otp || !newPassword) {
      throw new BadRequestException('Tous les champs sont requis.');
    }

    let normalizedTarget = identifier;
    if (channel === 'phone') {
      const normalized = normalizeAlgerianPhone(identifier);
      if (normalized) normalizedTarget = normalized;
    } else {
      normalizedTarget = identifier.toLowerCase();
    }

    const redisKey = `reset:pwd:${channel}:${normalizedTarget}`;
    const cachedRaw = await this.redisCache.get(redisKey);
    if (!cachedRaw) {
      throw new OTPExpiredException(
        'Le code de réinitialisation a expiré ou est invalide.',
      );
    }

    const cached = JSON.parse(cachedRaw);
    const isValidOtp = await bcrypt.compare(String(otp), cached.otpHash);

    if (!isValidOtp) {
      await this.failOtpChallenge(redisKey);
      throw new InvalidOTPException('Code de vérification invalide.');
    }

    const user = await this.userRepository.findOneById(cached.userId);
    if (!user) {
      throw new UserNotFoundException('Utilisateur introuvable.');
    }

    user.password = await bcrypt.hash(newPassword, 12);
    user.passwordSetAt = new Date();
    await this.userRepository.save(user);

    await this.blacklistAllUserRefreshTokens(user.id);
    await this.redisCache.del(redisKey);

    this.logSecurityEvent({
      eventType: SecurityEventType.PASSWORD_CHANGED,
      userId: user.id,
      email: user.email,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      metadata: { action: 'reset_password_confirmed', channel },
      timestamp: new Date(),
    });

    return await this.issueTokens(user, res, undefined, false, 'password');
  }

  private getReauthKey = (userId: string) => `reauth:pwd:${userId}`;
  private getReauthOkKey = (userId: string) => `reauth:pwd:ok:${userId}`;

  /**
   * "Confirm it's you" for a signed-in account (password set or change
   * without the current password). A code goes to the account's e-mail (else
   * its phone); the session is not touched — unlike signing in again, which
   * would drop the chosen workspace.
   */
  async requestReauthOtp(userId: string, req: Request) {
    const user = await this.dataSource
      .getRepository(UserEntity)
      .findOne({ where: { id: userId } });
    if (!user) throw new UnauthorizedException({ code: 'REAUTH_NO_ACCOUNT', message: 'Account not found' });
    const channel: 'email' | 'phone' = user.email ? 'email' : 'phone';
    const target = channel === 'email' ? user.email : user.phoneNumber;
    if (!target) {
      throw new BadRequestException({ code: 'REAUTH_NO_CONTACT', message: 'No e-mail or phone to send a code to' });
    }
    const otp = await this.OtpService.generateOtp();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await this.redisCache.set(
      this.getReauthKey(userId),
      JSON.stringify({ otpHash: await bcrypt.hash(String(otp), 10), attempts: 0 }),
      'EX',
      600,
    );
    if (channel === 'email') {
      const toName = [user.firstName, user.lastName].filter(Boolean).join(' ') || 'Utilisateur';
      await this.OtpService.sendEmailOtp(target, otp, toName, expiresAt);
    } else {
      await this.OtpService.sendSmsOtp(target, otp);
    }
    this.logSecurityEvent({
      eventType: SecurityEventType.OTP_SENT,
      userId,
      email: user.email,
      ipAddress: req.ip,
      userAgent: req.get('user-agent'),
      metadata: { action: 'reauth_request_otp', channel },
      timestamp: new Date(),
    });
    return { channel, target: this.maskIdentifier(target) };
  }

  /** Checks the code; the account may then set its password for 10 minutes. */
  async verifyReauthOtp(userId: string, otp: string) {
    const key = this.getReauthKey(userId);
    const raw = await this.redisCache.get(key);
    if (!raw) {
      throw new BadRequestException({ code: 'REAUTH_CODE_EXPIRED', message: 'Code expired: ask for a new one' });
    }
    const entry = JSON.parse(raw) as { otpHash: string; attempts: number };
    if (!(await bcrypt.compare(String(otp ?? '').trim(), entry.otpHash))) {
      entry.attempts = (entry.attempts ?? 0) + 1;
      if (entry.attempts >= 5) await this.redisCache.del(key);
      else await this.redisCache.set(key, JSON.stringify(entry), 'EX', 600);
      throw new BadRequestException({ code: 'REAUTH_CODE_INVALID', message: 'Incorrect code' });
    }
    await this.redisCache.del(key);
    await this.redisCache.set(this.getReauthOkKey(userId), '1', 'EX', 600);
    return { ok: true };
  }

  async setPassword(
    userId: string,
    dto: SetPasswordDto,
    req: Request,
    res: Response,
  ) {
    const user = await this.dataSource
      .getRepository(UserEntity)
      .createQueryBuilder('user')
      .addSelect('user.password')
      .where('user.id = :id', { id: userId })
      .getOne();
    if (!user) throw new BadRequestException('User not found');

    // Lockout check at top (brute-force guard on currentPassword)
    if (await this.isPasswordMethodLocked(user.phoneNumber)) {
      return res.status(429).json({
        code: 'PASSWORD_METHOD_LOCKED',
        message: 'Trop de tentatives. Utilisez un code OTP.',
      });
    }

    const hadPassword = !!user.passwordSetAt; // snapshot BEFORE save

    const OTP_GRACE_MS = 10 * 60 * 1000;
    // A code just confirmed for this signed-in account (POST /auth/reauth/verify)
    const reauthOk =
      (await this.redisCache.get(this.getReauthOkKey(userId))) !== null;
    const hasRecentOtp =
      reauthOk ||
      !!(
        req.user?.otpVerifiedAt &&
        Date.now() - req.user.otpVerifiedAt < OTP_GRACE_MS
      );

    if (hasRecentOtp) {
      // OTP-authenticated: covers first-set AND forgot-password reset
    } else if (hadPassword && dto.currentPassword) {
      const valid = await bcrypt.compare(dto.currentPassword, user.password!);
      if (!valid) {
        const locked = await this.incrementPasswordAttempts(user.phoneNumber);
        if (locked) {
          return res.status(429).json({
            code: 'PASSWORD_METHOD_LOCKED',
            message: 'Trop de tentatives. Utilisez un code OTP.',
          });
        }
        throw new UnauthorizedException('Incorrect current password');
      }
      await this.resetPasswordAttempts(user.phoneNumber); // clear counter on success
    } else {
      throw new UnauthorizedException({
        code: 'OTP_REAUTH_REQUIRED',
        message: 'Veuillez vous reconnecter par OTP.',
      });
    }

    if (dto.newPassword === dto.currentPassword) {
      throw new BadRequestException('New password must differ.');
    }

    user.password = await bcrypt.hash(dto.newPassword, 12);
    user.passwordSetAt = new Date();
    await this.userRepository.save(user);
    if (reauthOk) await this.redisCache.del(this.getReauthOkKey(userId));

    await this.blacklistAllUserRefreshTokens(userId);

    this.logSecurityEvent({
      eventType: hadPassword
        ? SecurityEventType.PASSWORD_CHANGED
        : SecurityEventType.PASSWORD_SET,
      userId,
      email: user.email,
      ipAddress: req.ip,
      timestamp: new Date(),
    });

    const staySignedIn = req.user?.staySignedIn ?? false;
    const context = req.user?.activeFacilityId
      ? {
          facilityId: req.user.activeFacilityId,
          role: req.user.activeRole!,
          facilityType: req.user.activeFacilityType!,
        }
      : undefined;
    await this.issueTokens(user, res, context, staySignedIn, 'password');
  }

  /**
   * "Resend code" for any challenge-based sign-in (phone OTP, password login
   * that requires a code, privileged accounts). Sends a new code to the same
   * account and keeps the same challengeId alive. Max 5 resends per challenge.
   */
  async resendChallenge(challengeId: string, req: Request, res: Response) {
    if (!challengeId) throw new BadRequestException('challengeId is required.');
    const key = this.getChallengeKey(challengeId);
    const identifier = await this.redisCache.get(key);
    if (!identifier) {
      throw new OTPExpiredException('OTP challenge expired or invalid.');
    }
    const countKey = `otp:challenge:resend:${challengeId}`;
    const count = await this.redisCache.incr(countKey);
    if (count === 1) {
      await this.redisCache.expire(countKey, Math.floor(this.OTP_EXPIRY_MS / 1000));
    }
    if (count > 5) {
      throw new BadRequestException('Too many codes requested. Please sign in again.');
    }

    const user = await this.userRepository.findByEmailOrPhone(identifier);
    if (!user) throw new OTPExpiredException('OTP challenge expired or invalid.');
    if (user.suspendedAt) {
      throw new ForbiddenException(
        "Ce compte a été suspendu par l'administration Shiffa. Contactez le support.",
      );
    }

    const otp = await this.OtpService.generateOtp();
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const expiresAt = new Date(Date.now() + this.OTP_EXPIRY_MS);
    await this.userRepository.update(user.id, {
      otp: hashedOtp,
      verificationExpiresAt: expiresAt,
    });
    await this.OtpService.sendOtpToAllChannels(user, otp, expiresAt);
    // Keep the challenge valid for the new code's lifetime
    await this.redisCache.set(key, identifier, 'EX', Math.floor(this.OTP_EXPIRY_MS / 1000));
    this.logSecurityEvent({
      eventType: SecurityEventType.OTP_SENT,
      userId: user.id,
      email: user.email || user.phoneNumber,
      ipAddress: req.ip,
      timestamp: new Date(),
    });
    return res.json({
      challengeId,
      maskedEmail: user.email
        ? this.maskEmail(user.email)
        : user.phoneNumber
          ? this.maskPhone(user.phoneNumber)
          : '',
    });
  }

  async regenerateOtp(signUpDto: SendOtpDto, req: Request, res: Response) {
    const { email } = signUpDto;
    const existingUser = await this.userRepository.findOneByEmail(
      email.toLowerCase(),
    );

    if (existingUser) {
      const message = await this.OtpService.regenerateOtp({
        email: email.toLowerCase(),
      });
      return res.send({ message, email: email.toLowerCase() });
    }

    const pendingRaw = await this.redisCache.get(
      this.getSignupOtpKey(email.toLowerCase()),
    );
    if (!pendingRaw) throw new OTPExpiredException('No pending signup found.');

    const otp = await this.OtpService.generateOtp();
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const pending = JSON.parse(pendingRaw);
    pending.otpHash = hashedOtp;
    pending.expiresAt = Date.now() + this.OTP_EXPIRY_MS;
    await this.redisCache.set(
      this.getSignupOtpKey(email.toLowerCase()),
      JSON.stringify(pending),
      'EX',
      Math.floor(this.OTP_EXPIRY_MS / 1000),
    );
    await this.OtpService.sendOtpToAllChannels(
      pending,
      otp,
      new Date(pending.expiresAt),
    );

    return res.send({
      message: 'A new OTP has been sent.',
      email: email.toLowerCase(),
    });
  }

  async createAdminUser(
    createUserDto: AdminSignUpDto,
    req: Request,
    res: Response,
  ): Promise<Response> {
    const { email, firstName, lastName, phoneNumber } = createUserDto;
    const otp = await this.OtpService.generateOtp();
    const hashedOtp = await bcrypt.hash(String(otp), 10);
    const pendingPayload = {
      firstName,
      lastName,
      email: email.toLowerCase(),
      phoneNumber,
      role: role_type.ADMIN,
      otpHash: hashedOtp,
      expiresAt: Date.now() + this.OTP_EXPIRY_MS,
    };
    await this.redisCache.set(
      this.getSignupOtpKey(email),
      JSON.stringify(pendingPayload),
      'EX',
      Math.floor(this.OTP_EXPIRY_MS / 1000),
    );
    await this.OtpService.sendOtpToAllChannels(
      pendingPayload,
      otp,
      new Date(pendingPayload.expiresAt),
    );
    return res.send({ message: 'OTP sent to your email', email });
  }

  async createClinicOwnerUser(
    createClinicOwnerDto: CreateClinicOwnerDto,
    res: Response,
  ): Promise<Response> {
    const { user, businessLicense } = createClinicOwnerDto;
    const createdUser = await this.userRepository.create({
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      role: role_type.CLINIC_OWNER,
      phoneNumber: user.phoneNumber,
      otp: null,
    });
    const clinicOwner = await this.clinicOwnerRepository.createCLinicOwner(
      businessLicense,
      createdUser,
    );
    await this.clinicOwnerRepository.save(clinicOwner);
    return res.send({ message: 'Clinic owner user created successfully' });
  }

  async createOwnerUser(
    signUpDto: AdminSignUpDto,
    role: role_type,
    res: Response,
  ): Promise<Response> {
    const { email, firstName, lastName, phoneNumber } = signUpDto;
    const existingUser = await this.userRepository.findOneByEmailOrPhone(
      email,
      phoneNumber,
    );
    if (existingUser) {
      throw new BadRequestException('User already exists');
    }

    const user = await this.userRepository.create({
      firstName,
      lastName,
      email: email.toLowerCase(),
      role: role,
      phoneNumber,
      otp: null,
      isActive: true, // Auto-activate for admin-created owners
    });

    await this.userRepository.save(user);
    await ensurePatientProfile(this.dataSource.manager, user);

    const owner = await this.clinicOwnerRepository.createCLinicOwner(
      'AUTO_GENERATED_LICENSE',
      user,
    );
    await this.clinicOwnerRepository.save(owner);

    return res.send({ message: `${role} user created successfully` });
  }

}
