import { applySchedulingSettings } from './scheduling-mode';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, Repository } from 'typeorm';
import { ClinicBranchEntity } from './entity/clinic_branch.entity';
import { CreateBranchDto } from './dto/create-clinic_branch.dto';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { v4 as uuidv4 } from 'uuid';
import { UpdateClinicBranchDto } from './dto/update-clinic_branch.dto';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { RatingRepository } from 'src/rating/rating.repository';

@Injectable()
export class ClinicBranchRepository {
  constructor(
    private readonly ratingRepository: RatingRepository,
    @InjectRepository(ClinicBranchEntity)
    private readonly clinicBranchRepository: Repository<ClinicBranchEntity>,
    @InjectRepository(DoctorBranchAssociationEntity)
    private readonly assocRepository: Repository<DoctorBranchAssociationEntity>,
  ) {}
  normalizeTime(t?: string, fallback = '08:00') {
    if (!t) return fallback;
    const cleaned = t.replace(/\s+/g, '');
    if (/^([0-1]?\d|2[0-3])$/.test(cleaned))
      return `${cleaned.padStart(2, '0')}:00`;
    const m = cleaned.match(/^([0-1]?\d|2[0-3]):([0-5]\d)(:?\d{0,2})?$/);
    if (m) return `${m[1].padStart(2, '0')}:${m[2]}`;
    return fallback;
  }

  async createBranchAndAttachToAClinic(
    createBranchDto: CreateBranchDto,
    clinic: ClinicEntity,
    isMainBranch: boolean = false,
  ): Promise<ClinicBranchEntity> {
    const {
      address,
      acceptedInsurance,
      openingTime,
      openDays,
      closingTime,
      appointmentDuration,
      commune,
      email,
      isActive,
      latitude,
      longitude,
      phoneNumber,
      phones,
      wilaya,
      onlineBookingEnabled,
      isMainBranch: _isMainBranch, // ignore if provided in DTO, use function arg
    } = createBranchDto;

    const safeOpeningTime = this.normalizeTime(openingTime, '08:00');
    const safeClosingTime = this.normalizeTime(closingTime, '17:00');

    const branch = this.clinicBranchRepository.create({
      id: uuidv4(),
      clinicId: clinic.id,
      clinic,
      address,
      acceptedInsurance,
      appointmentDuration,
      commune,
      email,
      isActive,
      latitude,
      longitude,
      phoneNumber,
      phones: (phones as any) ?? null,
      wilaya,
      isMainBranch: isMainBranch,
      openingTime: safeOpeningTime,
      openDays,
      closingTime: safeClosingTime,
    });
    return this.clinicBranchRepository.save(branch);
  }
  async updateBranch(
    branchId: string,
    updateBranchDto: UpdateClinicBranchDto,
  ): Promise<ClinicBranchEntity> {
    const existingBranch = await this.clinicBranchRepository.findOne({
      where: { id: branchId },
    });
    if (!existingBranch) {
      throw new Error('Branch not found');
    }
    const {
      address,
      acceptedInsurance,
      openingTime,
      openDays,
      closingTime,
      appointmentDuration,
      commune,
      email,
      isActive,
      latitude,
      longitude,
      phoneNumber,
      phones,
      wilaya,
      onlineBookingEnabled,
      services,
      faqs,
      appointmentPreferences,
      rating,
      ratingCount,
      schedulingMode,
      branchQueueSettings,
    } = updateBranchDto;

    const safeOpening = this.normalizeTime(openingTime);
    const safeClosing = this.normalizeTime(closingTime);

    // An older form sending only phoneNumber edits the main number, keeping the others.
    let nextPhones: any = phones;
    if (phones === undefined && phoneNumber !== undefined && existingBranch.phones?.length) {
      nextPhones = phoneNumber
        ? existingBranch.phones.map((p) => (p.isPrimary ? { ...p, number: phoneNumber } : p))
        : existingBranch.phones.filter((p) => !p.isPrimary);
    }

    Object.assign(existingBranch, {
      address,
      acceptedInsurance,
      openingTime: safeOpening ?? existingBranch.openingTime,
      openDays,
      closingTime: safeClosing ?? existingBranch.closingTime,
      appointmentDuration,
      commune,
      email,
      isActive,
      latitude,
      longitude,
      phoneNumber,
      ...(nextPhones !== undefined ? { phones: nextPhones } : {}),
      wilaya,
      onlineBookingEnabled,
      services,
      faqs,
      appointmentPreferences,
      rating: rating ?? existingBranch.rating,
      ratingCount: ratingCount ?? existingBranch.ratingCount,
    });
    applySchedulingSettings(existingBranch, { schedulingMode, branchQueueSettings });
    return this.clinicBranchRepository.save(existingBranch);
  }
  async removeBranch(branchId: string): Promise<boolean> {
    const res = await this.clinicBranchRepository.delete(branchId);
    if (!res.affected) throw new Error('Branch not found');
    return !!res.affected;
  }

  async findByIds(branchIds: string[]): Promise<ClinicBranchEntity[]> {
    if (!branchIds.length) {
      return [];
    }

    return this.clinicBranchRepository.find({
      where: { id: In(branchIds) },
      relations: ['clinic'],
    });
  }

  async findById(branchId: string): Promise<ClinicBranchEntity | null> {
    return this.clinicBranchRepository.findOne({
      where: { id: branchId },
      relations: ['clinic', 'clinic.owner'],
    });
  }

  async findActiveByClinicId(clinicId: string): Promise<ClinicBranchEntity[]> {
    return this.clinicBranchRepository.find({
      where: { clinicId, isActive: true },
      order: { isMainBranch: 'DESC', createdAt: 'ASC' },
    });
  }

  async findAllByClinicId(clinicId: string): Promise<ClinicBranchEntity[]> {
    return this.clinicBranchRepository.find({
      where: { clinicId },
      order: { isMainBranch: 'DESC', createdAt: 'ASC' },
    });
  }

  async findAllWithClinic(): Promise<ClinicBranchEntity[]> {
    return this.clinicBranchRepository.find({
      order: { createdAt: 'DESC' },
      relations: ['clinic'],
    });
  }

  // ─── PUBLIC PORTFOLIO ──────────────────────────────────────────────────────

  /** Find a branch with its parent clinic for the public portfolio page. */
  async findPublicBranchById(id: string): Promise<ClinicBranchEntity | null> {
    return this.clinicBranchRepository.findOne({
      where: { id },
      relations: ['clinic'],
    });
  }

  /** Find all active branches of the same clinic, excluding the current one. */
  async findSiblingBranches(
    clinicId: string,
    excludeBranchId: string,
  ): Promise<ClinicBranchEntity[]> {
    return this.clinicBranchRepository.find({
      where: { clinicId, isActive: true, id: Not(excludeBranchId) },
      order: { isMainBranch: 'DESC', createdAt: 'ASC' },
    });
  }

  /** Find doctors actively associated with a branch — public-safe fields. */
  async findActiveDoctorsByBranchId(
    branchId: string,
  ): Promise<DoctorBranchAssociationEntity[]> {
    return this.assocRepository.find({
      where: {
        branchId,
        isActive: true,
        doctor: {
          isAvailable: true,
          user: {
            isActive: true,
          },
        },
      },
      relations: [
        'doctor',
        'doctor.user',
        'doctor.associations',
        'doctor.associations.branch',
        'doctor.associations.branch.clinic',
        'doctor.availabilities',
      ],
    });
  }

  /** Find doctors actively associated with any of the branches — public-safe fields. */
  async findActiveDoctorsByBranchIds(
    branchIds: string[],
  ): Promise<DoctorBranchAssociationEntity[]> {
    if (!branchIds || branchIds.length === 0) return [];
    return this.assocRepository.find({
      where: {
        branchId: In(branchIds),
        isActive: true,
        doctor: {
          isAvailable: true,
          user: {
            isActive: true,
          },
        },
      },
      relations: [
        'doctor',
        'doctor.user',
        'doctor.associations',
        'doctor.associations.branch',
        'doctor.associations.branch.clinic',
        'doctor.availabilities',
      ],
    });
  }

  /** Find clinic by subdomain (case-insensitive fallback) */
  async findClinicBySubdomain(subdomain: string): Promise<ClinicEntity | null> {
    const clean = subdomain.trim();
    const clinicRepo =
      this.clinicBranchRepository.manager.getRepository(ClinicEntity);
    return clinicRepo.findOne({
      where: [{ subdomain: clean.toLowerCase() }, { subdomain: clean }],
      relations: ['branches'],
    });
  }
  async save(branch: ClinicBranchEntity): Promise<ClinicBranchEntity> {
    return this.clinicBranchRepository.save(branch);
  }
  async rateBranch(
    branchId: string,
    userId: string,
    rating: number,
    comment?: string,
  ) {
    const branch = await this.clinicBranchRepository.findOne({
      where: { id: branchId },
    });
    if (!branch) throw new Error('Branch not found');
    const existingRating = await this.ratingRepository.findOne({
      where: { branch: { id: branchId }, user: { id: userId } },
    });
    if (existingRating) {
      existingRating.rating = rating;
      return await this.ratingRepository.save(existingRating);
    }
    // You must fetch the full user entity, not just id
    const userRepo = this.clinicBranchRepository.manager.getRepository('User');
    const user = await userRepo.findOne({ where: { id: userId } });
    if (!user) throw new Error('User not found');
    const newRating = await this.ratingRepository.create({
      branch: branch,
      userId: user.id,
      rating,
      comment,
    });
    return await this.ratingRepository.save(newRating);
  }
}
