import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { UserRepository } from './user.repository';
import { OtpService } from 'src/otp/otp.service';
import {
  UpdateProfileDto,
  InitiateEmailChangeDto,
  InitiatePhoneChangeDto,
  VerifyContactChangeDto,
  UpdateDoctorProfileDto,
  UpdateOwnerProfileDto,
} from './dto/user.dto';
// import Redis from 'ioredis'; // COMMENTED OUT — replaced by MemoryCacheService
// import { REDIS_CLIENTS } from 'src/redis/redis.module'; // COMMENTED OUT
import { MemoryCacheService } from 'src/cache/memory-cache.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { role_type } from 'src/common/enum/all.enum';
import { TEST_USERS_EMAILS } from 'src/common/constants/test-users';

@Injectable()
export class UserService {
  private readonly logger = new Logger(UserService.name);

  /** TTL for pending-change keys in Redis (15 minutes) */
  private readonly CHANGE_TTL = 15 * 60;

  constructor(
    private readonly userRepository: UserRepository,
    private readonly otpService: OtpService,
    private readonly redisCache: MemoryCacheService,
    @InjectRepository(DoctorEntity)
    private readonly doctorRepo: Repository<DoctorEntity>,
    @InjectRepository(ClinicOwnerEntity)
    private readonly ownerRepo: Repository<ClinicOwnerEntity>,
  ) {}

  /* ------------------------------------------------------------------ */
  /*  GET PROFILE                                                        */
  /* ------------------------------------------------------------------ */
  async getProfile(userId: string) {
    const user = await this.userRepository.findOneById(userId);
    if (!user) throw new BadRequestException('User not found');

    // Base profile
    const base = {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phoneNumber: user.phoneNumber,
      preferredLanguage: user.preferredLanguage,
      profileImageUrl: user.profileImageUrl,
      isEmailVerified: user.isEmailVerified,
      isPhoneVerified: user.isPhoneVerified,
      role: user.role,
      createdAt: user.createdAt,
    };

    // Attach role-specific fields if they exist, regardless of base role
    // This allows a Clinic Owner who is also a Doctor to see both sets of fields
    const doctor = await this.doctorRepo.findOne({ where: { userId } });
    if (doctor) {
      Object.assign(base, {
        specialization: doctor.specialization,
        subSpecializations: doctor.subSpecializations,
        languages: doctor.languages,
        bio: doctor.bio,
        education: doctor.education,
        certifications: doctor.certifications,
        yearsOfExperience: doctor.yearsOfExperience,
        isAvailable: doctor.isAvailable,
      });
    }

    const owner = await this.ownerRepo.findOne({ where: { userId } });
    if (owner) {
      Object.assign(base, {
        businessLicense: owner.businessLicense,
      });
    }

    return base;
  }

  /* ------------------------------------------------------------------ */
  /*  UPDATE BASIC PROFILE                                               */
  /* ------------------------------------------------------------------ */
  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const user = await this.userRepository.findOneById(userId);
    if (!user) throw new BadRequestException('User not found');

    const updates: Record<string, any> = {};
    if (dto.firstName !== undefined) updates.firstName = dto.firstName;
    if (dto.lastName !== undefined) updates.lastName = dto.lastName;
    if (dto.preferredLanguage !== undefined)
      updates.preferredLanguage = dto.preferredLanguage;

    if (Object.keys(updates).length === 0) {
      throw new BadRequestException('No fields to update');
    }

    const updated = await this.userRepository.update(userId, updates);
    return {
      id: updated.id,
      firstName: updated.firstName,
      lastName: updated.lastName,
      email: updated.email,
      phoneNumber: updated.phoneNumber,
      preferredLanguage: updated.preferredLanguage,
      profileImageUrl: updated.profileImageUrl,
      isEmailVerified: updated.isEmailVerified,
      isPhoneVerified: updated.isPhoneVerified,
      role: updated.role,
    };
  }
  async updateProfileImageUrl(userId: string, imageUrl: string) {
    const user = await this.userRepository.findOneById(userId);
    if (!user) throw new BadRequestException('User not found');

    const updated = await this.userRepository.update(userId, {
      profileImageUrl: imageUrl,
    });
    if (!updated) {
      throw new BadRequestException('Failed to update profile image URL');
    }
    return { profileImageUrl: updated.profileImageUrl };
  }
  /* ------------------------------------------------------------------ */
  /*  EMAIL CHANGE  –  step 1: send OTP to new email                     */
  /* ------------------------------------------------------------------ */
  async initiateEmailChange(userId: string, dto: InitiateEmailChangeDto) {
    const user = await this.userRepository.findOneById(userId);
    if (!user) throw new BadRequestException('User not found');

    // Make sure the new email isn't already taken
    const existing = await this.userRepository.findOneByEmail(dto.newEmail);
    if (existing && existing.id !== userId) {
      throw new BadRequestException(
        'Cet email est déjà utilisé par un autre compte.',
      );
    }

    // Generate OTP & hash it
    const otp = await this.otpService.generateOtp();
    const hashedOtp = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + this.CHANGE_TTL * 1000);

    // Store pending change in Redis keyed by userId
    await this.redisCache.set(
      this.emailChangeKey(userId),
      JSON.stringify({ newEmail: dto.newEmail, otp: hashedOtp }),
      'EX',
      this.CHANGE_TTL,
    );

    // Send OTP to the NEW email
    const userName = user.firstName || user.lastName || 'User';
    await this.otpService.sendEmailOtp(dto.newEmail, otp, userName, expiresAt);

    this.logger.log(
      `Email-change OTP sent to ${dto.newEmail} for user ${userId}`,
    );
    return { message: 'Un code OTP a été envoyé au nouvel email.' };
  }

  /* ------------------------------------------------------------------ */
  /*  EMAIL CHANGE  –  step 2: verify OTP & apply                        */
  /* ------------------------------------------------------------------ */
  async verifyEmailChange(userId: string, dto: VerifyContactChangeDto) {
    const raw = await this.redisCache.get(this.emailChangeKey(userId));
    if (!raw) {
      throw new BadRequestException(
        "Aucune demande de changement d'email en cours ou le délai est expiré.",
      );
    }

    const { newEmail, otp: hashedOtp } = JSON.parse(raw);
    const isTestOtp =
      dto.otp === '000000' &&
      TEST_USERS_EMAILS.includes(newEmail.toLowerCase());
    const isValid = isTestOtp || (await bcrypt.compare(dto.otp, hashedOtp));
    if (!isValid) {
      throw new BadRequestException('Code OTP invalide.');
    }

    // Apply the change
    await this.userRepository.update(userId, {
      email: newEmail,
      isEmailVerified: true,
    });

    // Cleanup
    await this.redisCache.del(this.emailChangeKey(userId));

    this.logger.log(`Email changed to ${newEmail} for user ${userId}`);
    return { message: 'Email mis à jour avec succès.', newEmail };
  }

  /* ------------------------------------------------------------------ */
  /*  PHONE CHANGE  –  step 1: send OTP (email fallback for now)         */
  /* ------------------------------------------------------------------ */
  async initiatePhoneChange(userId: string, dto: InitiatePhoneChangeDto) {
    const user = await this.userRepository.findOneById(userId);
    if (!user) throw new BadRequestException('User not found');

    // Make sure the new phone isn't already taken
    const existing = await this.userRepository.findByEmailOrPhone(dto.newPhone);
    if (existing && existing.id !== userId) {
      throw new BadRequestException(
        'Ce numéro de téléphone est déjà utilisé par un autre compte.',
      );
    }

    const otp = await this.otpService.generateOtp();
    const hashedOtp = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + this.CHANGE_TTL * 1000);

    // Store pending change in Redis
    await this.redisCache.set(
      this.phoneChangeKey(userId),
      JSON.stringify({ newPhone: dto.newPhone, otp: hashedOtp }),
      'EX',
      this.CHANGE_TTL,
    );

    // TODO: Send OTP via SMS (Twilio). For now, send to user's email as fallback.
    if (user.email) {
      const userName = user.firstName || user.lastName || 'User';
      await this.otpService.sendEmailOtp(user.email, otp, userName, expiresAt);
      this.logger.log(
        `Phone-change OTP sent to email ${user.email} for user ${userId}`,
      );
    } else {
      this.logger.warn(
        `No email for user ${userId} – cannot deliver phone-change OTP`,
      );
      throw new BadRequestException(
        "Impossible d'envoyer le code OTP. Aucun email associé.",
      );
    }

    return {
      message:
        'Un code OTP a été envoyé à votre email pour vérifier le changement de numéro.',
    };
  }

  /* ------------------------------------------------------------------ */
  /*  PHONE CHANGE  –  step 2: verify OTP & apply                        */
  /* ------------------------------------------------------------------ */
  async verifyPhoneChange(userId: string, dto: VerifyContactChangeDto) {
    const raw = await this.redisCache.get(this.phoneChangeKey(userId));
    if (!raw) {
      throw new BadRequestException(
        'Aucune demande de changement de téléphone en cours ou le délai est expiré.',
      );
    }

    const { newPhone, otp: hashedOtp } = JSON.parse(raw);
    // Note: Phone change bypass is less secure unless we check the user's email, so we fetch it.
    const user = await this.userRepository.findOneById(userId);
    const isTestOtp =
      dto.otp === '000000' &&
      user &&
      TEST_USERS_EMAILS.includes(user.email?.toLowerCase());
    const isValid = isTestOtp || (await bcrypt.compare(dto.otp, hashedOtp));
    if (!isValid) {
      throw new BadRequestException('Code OTP invalide.');
    }

    await this.userRepository.update(userId, {
      phoneNumber: newPhone,
      isPhoneVerified: true,
    });

    await this.redisCache.del(this.phoneChangeKey(userId));

    this.logger.log(`Phone changed to ${newPhone} for user ${userId}`);
    return { message: 'Numéro de téléphone mis à jour avec succès.', newPhone };
  }

  /* ------------------------------------------------------------------ */
  /*  DOCTOR PROFILE UPDATE (role-specific)                              */
  /* ------------------------------------------------------------------ */
  async updateDoctorProfile(userId: string, dto: UpdateDoctorProfileDto) {
    const user = await this.userRepository.findOneById(userId);
    if (!user) throw new BadRequestException('User not found');
    const doctor = await this.doctorRepo.findOne({ where: { userId } });
    if (!doctor) {
      throw new BadRequestException(
        'Only doctors can update doctor profile fields. No doctor profile found.',
      );
    }

    const updates: Partial<DoctorEntity> = {};
    if (dto.specialization !== undefined)
      updates.specialization = dto.specialization;
    if (dto.subSpecializations !== undefined)
      updates.subSpecializations = dto.subSpecializations;
    if (dto.languages !== undefined) updates.languages = dto.languages;
    if (dto.bio !== undefined) updates.bio = dto.bio;
    if (dto.education !== undefined) updates.education = dto.education;
    if (dto.certifications !== undefined)
      updates.certifications = dto.certifications;
    if (dto.yearsOfExperience !== undefined)
      updates.yearsOfExperience = dto.yearsOfExperience;
    if (dto.isAvailable !== undefined) updates.isAvailable = dto.isAvailable;

    if (Object.keys(updates).length === 0) {
      throw new BadRequestException('No fields to update');
    }

    Object.assign(doctor, updates);
    const saved = await this.doctorRepo.save(doctor);

    return {
      specialization: saved.specialization,
      subSpecializations: saved.subSpecializations,
      languages: saved.languages,
      bio: saved.bio,
      education: saved.education,
      certifications: saved.certifications,
      yearsOfExperience: saved.yearsOfExperience,
      isAvailable: saved.isAvailable,
    };
  }

  /* ------------------------------------------------------------------ */
  /*  CLINIC OWNER PROFILE UPDATE (role-specific)                        */
  /* ------------------------------------------------------------------ */
  async updateOwnerProfile(userId: string, dto: UpdateOwnerProfileDto) {
    const user = await this.userRepository.findOneById(userId);
    if (!user) throw new BadRequestException('User not found');
    // Every facility type (clinic, pharmacy, lab, radiology, hospital) is owned
    // through the same clinic_owner record, looked up below.
    const ownerRoles: string[] = [
      role_type.CLINIC_OWNER,
      role_type.PHARMACY_OWNER,
      role_type.LAB_OWNER,
      role_type.RADIOLOGY_OWNER,
      role_type.HOSPITAL_OWNER,
    ];
    if (!ownerRoles.includes(user.role)) {
      throw new BadRequestException(
        'Only facility owners can update owner profile fields.',
      );
    }

    const owner = await this.ownerRepo.findOne({ where: { userId } });
    if (!owner)
      throw new BadRequestException('Clinic owner profile not found.');

    if (dto.businessLicense !== undefined) {
      owner.businessLicense = dto.businessLicense;
    } else {
      throw new BadRequestException('No fields to update');
    }

    const saved = await this.ownerRepo.save(owner);

    return {
      businessLicense: saved.businessLicense,
    };
  }

  /* ------------------------------------------------------------------ */
  /*  Redis key helpers                                                  */
  /* ------------------------------------------------------------------ */
  private emailChangeKey(userId: string) {
    return `user:email-change:${userId}`;
  }

  private phoneChangeKey(userId: string) {
    return `user:phone-change:${userId}`;
  }
}
