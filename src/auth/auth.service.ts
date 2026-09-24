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
// import Redis from 'ioredis'; // COMMENTED OUT — replaced by MemoryCacheService
// import { REDIS_CLIENTS } from 'src/redis/redis.module'; // COMMENTED OUT
import { MemoryCacheService } from 'src/cache/memory-cache.service';
import {
  SecurityAuditService,
  SecurityEventType,
} from 'src/common/services/security-audit.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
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
import { TEST_USERS_EMAILS, TEST_USERS } from 'src/common/constants/test-users';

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
    const firstName = loginDto.firstName?.trim();
    const lastName = loginDto.lastName?.trim();
    const phoneNumber = loginDto.phoneNumber?.trim();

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
    await this.OtpService.sendOtpToAllChannels(user, otp, expirationTime);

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
    const { email, phoneNumber, firstName, lastName, bloodType, dateOfBirth, termsAccepted } =
      createUserDto;

    if (!termsAccepted) {
      throw new BadRequestException('You must accept the terms and conditions to create an account.');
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

  private async issueTokens(
    user: UserEntity,
    res: Response,
    providedContext?: {
      facilityId: string;
      role: string;
      facilityType: string;
    },
  ): Promise<void> {
    const payload: any = {
      role: user.role,
      phoneNumber: user.phoneNumber,
      email: user.email,
      sub: user.id,
    };

    // If context is provided (from selectContext), embed it directly
    if (providedContext) {
      payload.activeFacilityId = providedContext.facilityId;
      payload.activeRole = providedContext.role;
      payload.activeFacilityType = providedContext.facilityType;
    } else {
      // Find all contexts
      const ownerships = await this.dataSource
        .getRepository(FacilityOwnershipEntity)
        .find({ where: { userId: user.id }, relations: ['clinic'] });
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
           WHERE dba.doctor_id = $1`,
          [doctorEntity.id],
        );
        const doctorClinicsSeen = new Set<string>();
        doctorBranchAssocs.forEach((row: any) => {
          if (!doctorClinicsSeen.has(row.clinic_id)) {
            doctorClinicsSeen.add(row.clinic_id);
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

      if (uniqueRoles.length > 1) {
        // Issue base token without context, frontend must call /select-context
        const accessToken = this.jwtService.sign(payload, {
          secret: this.configService.get<string>('ACCESS_TOKEN_SECRET'),
          expiresIn: '15m',
        });
        const refreshToken = this.jwtService.sign(payload, {
          secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
          expiresIn: '7d',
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
          this.getCookieOptions(7 * 24 * 60 * 60 * 1000),
        );

        const { otp, verificationExpiresAt, ...safeUser } = user as any;
        res.json({
          user: safeUser,
          requiresContextSelection: true,
          contexts: uniqueContexts,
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
      user.role === role_type.CLINIC_OWNER ||
      user.role === role_type.PHARMACY_OWNER ||
      user.role === role_type.LAB_OWNER ||
      user.role === role_type.RADIOLOGY_OWNER ||
      payload.activeRole === 'OWNER'
    ) {
      const owner = await this.clinicOwnerRepository.findOneById(user.id);
      if (owner) payload.ownerId = owner.id;
    }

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

    // Enrich with clinic/subscription for frontend UX
    const enrichedUser = await this.getUserFromToken(
      user.id,
      payload.activeFacilityId,
    );
    res.json({
      user: {
        ...enrichedUser,
        activeRole: payload.activeRole,
        activeFacilityId: payload.activeFacilityId,
        activeFacilityType: payload.activeFacilityType,
      },
      requiresContextSelection: false,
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
             WHERE dba.doctor_id = $1 AND cb.clinic_id = $2 LIMIT 1`,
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
    const currentRefreshToken = req.cookies['refresh_token'];
    if (currentRefreshToken) {
      await this.blacklistRefreshToken(currentRefreshToken);
      const userTokenKey = this.getRefreshTokenUserKey(userId);
      await this.redisCache.srem(userTokenKey, currentRefreshToken);
    }

    return this.issueTokens(user, res, { facilityId, role, facilityType });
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

    const userPayload: any = {
      phoneNumber: user.phoneNumber,
      sub: user.id,
      role: user.role,
    };
    if (user.role === role_type.DOCTOR) {
      const doctor = await this.dataSource
        .getRepository(DoctorEntity)
        .findOne({ where: { userId: user.id } });
      if (doctor) userPayload.doctorId = doctor.id;
    } else if (
      user.role === role_type.CLINIC_OWNER ||
      user.role === role_type.PHARMACY_OWNER ||
      user.role === role_type.LAB_OWNER ||
      user.role === role_type.RADIOLOGY_OWNER
    ) {
      const owner = await this.clinicOwnerRepository.findOneById(user.id);
      if (owner) userPayload.ownerId = owner.id;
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

      // Generate new refresh token
      newRefreshToken = this.jwtService.sign(userPayload, {
        secret: this.configService.get<string>('REFRESH_TOKEN_SECRET'),
        expiresIn: '7d',
      });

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

  async getUserFromToken(id: string, providedBranchId?: string) {
    const user = await this.userRepository.findOneById(id);
    if (!user) {
      throw new BadRequestException('User not found');
    }

    const { otp, verificationExpiresAt, ...safeUser } = user as any;

    // 1. Load active staff records (global user role may not match clinic staff role).
    let permissions: string[] = [];
    let effectiveRole = user.role;
    let activeStaffRecords: ClinicStaffEntity[] = [];

    if (user.role === role_type.CLINIC_OWNER) {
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
        null,
        providedBranchId,
        null,
        user,
      );

    if (activeStaffRecords.length > 0) {
      const primaryStaff =
        (context.clinicId
          ? activeStaffRecords.find((s) => s.clinicId === context.clinicId)
          : null) ?? activeStaffRecords[0];
      effectiveRole = primaryStaff.role as unknown as role_type;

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
      staffRoleValues.includes(effectiveRole as string) &&
      clinicData?.subscription?.plan?.features
    ) {
      permissions = filterPermissionsByPlan(
        permissions as staff_permission[],
        clinicData.subscription.plan.features,
      );
    }

    // For Clinic Owners, fetch their account limits (maxClinics)
    let maxClinics = 1;
    if (user.role === role_type.CLINIC_OWNER) {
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
      user.role === role_type.CLINIC_OWNER
    ) {
      const doctor = await this.dataSource
        .getRepository(DoctorEntity)
        .findOne({ where: { userId: user.id } });
      if (doctor) {
        doctorId = doctor.id;
        specialization = doctor.specialization;
      }
    }

    return {
      ...safeUser,
      role: effectiveRole,
      permissions,
      maxClinics,
      doctorId,
      doctorSpecialization: specialization,
      clinic: clinicData,
      subscription: clinicData?.subscription,
    };
  }

  private async getClinicSubscriptionData(clinicId: string) {
    const subscription = await this.dataSource
      .getRepository(ClinicSubscriptionEntity)
      .findOne({
        where: { clinicId },
        relations: ['plan'],
      });

    return {
      id: clinicId,
      subscription: subscription
        ? {
            status: subscription.status,
            trialEndsAt: subscription.trialEndsAt,
            endDate: subscription.endDate,
            gracePeriodDays: subscription.gracePeriodDays,
            plan: subscription.plan
              ? {
                  tier: subscription.plan.tier,
                  name: subscription.plan.name,
                  features: subscription.plan.features,
                  maxDoctors: subscription.plan.maxDoctors,
                  maxBranches: subscription.plan.maxBranches,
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
    const { email, otp } = verifyOtpDto;
    const normalizedEmail = email.toLowerCase();

    if (await this.isAccountLocked(normalizedEmail)) {
      throw new BadRequestException('Account is temporarily locked.');
    }

    const existingUser =
      await this.userRepository.findOneByEmail(normalizedEmail);
    if (existingUser) {
      const isVerified = await this.OtpService.VerifyOtp(
        { email: normalizedEmail, otp },
        res,
      );
      if (isVerified) {
        await this.resetOtpAttempts(normalizedEmail);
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
      await this.incrementOtpAttempts(normalizedEmail);
      throw new OTPExpiredException('Invalid OTP.');
    }

    const pendingRaw = await this.redisCache.get(
      this.getSignupOtpKey(normalizedEmail),
    );
    if (!pendingRaw)
      throw new OTPExpiredException('OTP has expired or is invalid.');

    const pending = JSON.parse(pendingRaw);
    const isTestOtp =
      String(otp) === '000000' && TEST_USERS_EMAILS.includes(normalizedEmail);
    const isValidOtp =
      isTestOtp || (await bcrypt.compare(String(otp), pending.otpHash));
    if (!isValidOtp) {
      await this.incrementOtpAttempts(normalizedEmail);
      throw new InvalidOTPException('Invalid OTP.');
    }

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
    }

    user.isEmailVerified = true;
    await this.userRepository.save(user);
    await this.redisCache.del(this.getSignupOtpKey(normalizedEmail));
    await this.issueTokens(user, res);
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
    createUserDto: signUpDto,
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
    signUpDto: signUpDto,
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

    const owner = await this.clinicOwnerRepository.createCLinicOwner(
      'AUTO_GENERATED_LICENSE',
      user,
    );
    await this.clinicOwnerRepository.save(owner);

    return res.send({ message: `${role} user created successfully` });
  }

  async seedTestUsers() {
    const results = [];
    for (const testUser of TEST_USERS) {
      const existing = await this.userRepository.findOneByEmail(testUser.email);
      if (!existing) {
        const user = await this.userRepository.create({
          firstName: testUser.firstName,
          lastName: testUser.lastName,
          email: testUser.email.toLowerCase(),
          role: testUser.role,
          phoneNumber: testUser.phoneNumber,
          otp: null,
          isActive: true,
        });
        await this.userRepository.save(user);

        if (testUser.role === role_type.PATIENT) {
          try {
            await this.patientRepository.createPatient({
              userId: user.id,
              firstName: user.firstName,
              lastName: user.lastName,
            } as any);
          } catch {}
        } else if (
          testUser.role === role_type.CLINIC_OWNER ||
          testUser.role === role_type.PHARMACY_OWNER ||
          testUser.role === role_type.LAB_OWNER ||
          testUser.role === role_type.RADIOLOGY_OWNER
        ) {
          try {
            const owner = await this.clinicOwnerRepository.createCLinicOwner(
              'TEST_LICENSE',
              user,
            );
            await this.clinicOwnerRepository.save(owner);
          } catch {}
        } else if (testUser.role === role_type.DOCTOR) {
          try {
            const doctor = await this.dataSource
              .getRepository(DoctorEntity)
              .create({
                userId: user.id,
                specialization: 'GENERAL_MEDICINE' as any,
              });
            await this.dataSource.getRepository(DoctorEntity).save(doctor);
          } catch {}
        }

        results.push(`Created: ${testUser.role} (${testUser.email})`);
      } else {
        results.push(`Exists: ${testUser.role} (${testUser.email})`);
      }
    }
    return { message: 'Test users seeding completed', details: results };
  }
}
