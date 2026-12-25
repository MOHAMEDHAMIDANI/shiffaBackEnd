import { resolveSpecialty } from 'src/specialty/catalog/specialty-catalog.service';
import { DataSource } from 'typeorm';
import { DoctorAvailabilityEntity } from 'src/doctor_availability/entity/doctor_availability.entity';
import { pickBookingMode } from 'src/clinic_branch/booking-mode';
import { resolveWorkingDay } from 'src/working_hours/working-hours.service';
import { ensurePatientProfile } from 'src/patient/ensure-patient-profile';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DoctorEntity } from './entity/doctor.entity';
import { CreateDoctorDto } from './dto/create-doctor.dto';
import { UpdateDoctorDto } from './dto/update-doctor.dto';
import { ClaimInvitationDto } from './dto/claim-invitation.dto';
import { RegisterSelfAsDoctorDto } from './dto/register-self.dto';
import { DoctorRepository } from './doctor.repository';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { ClinicStaffRepository } from 'src/clinic_staff/clinic_staff.repository';
import { DoctorClinicRepository } from 'src/doctor_clinic/doctor_clinic.repository';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { DoctorBranchAssociationRepository } from 'src/doctor-branch-association/doctor_branch_association.repository';
import { UserRepository } from 'src/user/user.repository';
import { role_type } from 'src/common/enum/all.enum';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  PublicDoctorProfileDto,
  PublicDoctorBranchDto,
} from './dto/public-doctor.dto';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { DoctorAvailabilityRepository } from 'src/doctor_availability/doctor_availability.repository';
import { OtpService } from 'src/otp/otp.service';
import { nanoid } from 'nanoid';
import { RatingRepository } from 'src/rating/rating.repository';
import { SearchIndexerService } from 'src/search/search.indexer.service';
import { SubscriptionLifecycleService } from 'src/subscription/subscription-lifecycle.service';
import { SubscriptionStatus } from 'src/common/enum/all.enum';

@Injectable()
export class DoctorService {
  constructor(
    private readonly DoctorRepository: DoctorRepository,
    private readonly doctorClinicRepository: DoctorClinicRepository,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
    private readonly doctorBranchAssociationRepository: DoctorBranchAssociationRepository,
    private readonly userRepository: UserRepository,
    private readonly eventEmitter: EventEmitter2,
    private readonly doctorAvailabilityRepository: DoctorAvailabilityRepository,
    private readonly otpService: OtpService,
    private readonly ratingRepository: RatingRepository,
    private readonly searchIndexer: SearchIndexerService,
    private readonly subscriptionService: SubscriptionLifecycleService,
    private readonly clinicBranchRepository: ClinicBranchRepository,
    private readonly clinicStaffRepository: ClinicStaffRepository,
    private readonly dataSource: DataSource,
  ) {}
  logger = new Logger(DoctorService.name);
  async create(
    CreateDoctorDto: CreateDoctorDto,
    ownerId?: string,
  ): Promise<DoctorEntity> {
    const ownerContext = await this.resolveOwnerContext(ownerId);

    // ✅ CORRECTED: Use branchIds instead of clinicBranchIds
    const { branchIds = [], ...rest } = CreateDoctorDto;

    // ✅ CORRECTED: Use primaryBranchId from the DTO
    const primaryBranchId = this.resolvePrimaryBranchId(
      rest.primaryBranchId, // ✅ Now using primaryBranchId
      ownerContext,
    );

    // --- Subscription Limit Check ---
    const clinicId = ownerContext.branchToClinic.get(primaryBranchId);
    if (clinicId) {
      const sub = await this.subscriptionService.getSubscription(await this.billingRoot(clinicId));
      if (
        !sub ||
        ![SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL].includes(
          sub.status,
        )
      ) {
        throw new ForbiddenException(
          'An active subscription is required to add doctors.',
        );
      }
      const existingDoctors = await this.findByClinic(clinicId);
      // Base plan + this facility's custom terms (clinic_plan_override)
      const effective = await this.subscriptionService
        .resolveEffectivePlan(await this.billingRoot(clinicId))
        .catch(() => null);
      const doctorLimit = effective?.maxDoctors ?? sub.plan?.maxDoctors ?? 1;
      if (existingDoctors.length >= doctorLimit) {
        throw new ForbiddenException(
          `Limit reached: Your current plan (${sub.plan?.name || 'N/A'}) allows a maximum of ${doctorLimit} doctors Clinic-wide.`,
        );
      }
    }
    // --------------------------------
    const { firstName, lastName, email, phoneNumber } = CreateDoctorDto.user;

    // Generate invitation token
    const invitationToken = nanoid(32);
    const invitationExpiresAt = new Date();
    invitationExpiresAt.setDate(invitationExpiresAt.getDate() + 7); // 7 days

    const createdUser = await this.userRepository.create({
      firstName: firstName,
      lastName: lastName,
      email: email,
      role: role_type.DOCTOR,
      phoneNumber: phoneNumber,
      otp: null,
      isActive: false,
      invitationToken,
      invitationExpiresAt,
    });
    this.logger.log(`Created user for doctor with ID: ${createdUser.id} `);
    if (!createdUser) {
      throw new BadRequestException('Failed to create user for doctor');
    }

    // Send invitation email (non-blocking)
    if (email) {
      const doctorName =
        `${firstName ?? ''} ${lastName ?? ''}`.trim() || 'Docteur';
      this.otpService
        .sendInvitationEmail(email, doctorName, invitationToken)
        .catch((err) =>
          this.logger.error(
            `Failed to send invitation email to ${email}: ${err.message}`,
          ),
        );
    }

    const doctorPayload = {
      ...rest,
      specialization: resolveSpecialty(rest.specialization) ?? rest.specialization,
      primaryBranchId,
    } as CreateDoctorDto;
    const doctor = await this.DoctorRepository.create(
      createdUser,
      doctorPayload,
    );

    await this.syncDoctorBranchAssociations(
      doctor.id,
      primaryBranchId,
      branchIds,
      ownerContext,
    );

    this.eventEmitter.emit('doctor.created', {
      doctorId: doctor.id,
      ownerId,
    });

    // Auto-reindex
    try {
      await this.searchIndexer.reindexDoctorById(doctor.id);
    } catch (err) {
      this.logger.error(
        `Failed to reindex doctor ${doctor.id} after creation: ${err.message}`,
      );
    }

    // The invitation link needs the token, a hidden column: give it from here, never
    // from a reloaded user (it would be undefined → "claim-invitation?token=undefined")
    if ((doctor as any).user) (doctor as any).user.invitationToken = invitationToken;
    return Object.assign(doctor, { invitationToken });
  }

  /**
   * The facility whose subscription covers this one: an internal department (lab, radiology
   * unit of a clinic) runs under its parent's plan.
   */
  private async billingRoot(clinicId: string): Promise<string> {
    const [row] = await this.dataSource.query(`SELECT COALESCE(parent_clinic_id, id) AS root FROM clinic WHERE id = $1`, [clinicId]);
    return row?.root ?? clinicId;
  }

  async registerSelf(
    userId: string,
    dto: RegisterSelfAsDoctorDto,
  ): Promise<DoctorEntity> {
    const ownerContext = await this.resolveOwnerContext(userId);

    const { branchIds = [], ...rest } = dto;
    const primaryBranchId = this.resolvePrimaryBranchId(
      rest.primaryBranchId,
      ownerContext,
    );

    // Already a doctor (e.g. at his clinic) and now also working at his radiology center or
    // lab: same doctor account, one more facility. His other facilities are never touched.
    const existingDoctor = await this.DoctorRepository.findByUserId(userId);
    if (existingDoctor) {
      return this.addFacilitiesToDoctor(existingDoctor, [primaryBranchId, ...branchIds], ownerContext, userId);
    }

    // --- Subscription Limit Check ---
    const clinicId = ownerContext.branchToClinic.get(primaryBranchId);
    if (clinicId) {
      const sub = await this.subscriptionService.getSubscription(await this.billingRoot(clinicId));
      if (
        !sub ||
        ![SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL].includes(
          sub.status,
        )
      ) {
        throw new ForbiddenException(
          'An active subscription is required to add doctors.',
        );
      }
      const existingDoctors = await this.findByClinic(clinicId);
      // Base plan + this facility's custom terms (clinic_plan_override)
      const effective = await this.subscriptionService
        .resolveEffectivePlan(await this.billingRoot(clinicId))
        .catch(() => null);
      const doctorLimit = effective?.maxDoctors ?? sub.plan?.maxDoctors ?? 1;
      if (existingDoctors.length >= doctorLimit) {
        throw new ForbiddenException(
          `Limit reached: Your current plan (${sub.plan?.name || 'N/A'}) allows a maximum of ${doctorLimit} doctors Clinic-wide.`,
        );
      }
    }
    // --------------------------------

    // Get existing user
    const existingUser = await this.userRepository.findOneById(userId);
    if (!existingUser) {
      throw new NotFoundException('User not found');
    }

    const doctorPayload = {
      ...rest,
      specialization: resolveSpecialty(rest.specialization) ?? rest.specialization,
      primaryBranchId,
    } as CreateDoctorDto;

    const doctor = await this.DoctorRepository.create(
      existingUser,
      doctorPayload,
    );

    await this.syncDoctorBranchAssociations(
      doctor.id,
      primaryBranchId,
      branchIds,
      ownerContext,
    );

    this.eventEmitter.emit('doctor.created', {
      doctorId: doctor.id,
      ownerId: userId,
    });

    try {
      await this.searchIndexer.reindexDoctorById(doctor.id);
    } catch (err) {
      this.logger.error(
        `Failed to index self-registered doctor ${doctor.id}`,
        err,
      );
    }

    return doctor;
  }

  /** Link an existing doctor to more branches of facilities the caller owns (plan limits apply). */
  private async addFacilitiesToDoctor(
    doctor: DoctorEntity,
    branchIds: string[],
    ownerContext: Awaited<ReturnType<DoctorService['resolveOwnerContext']>>,
    userId: string,
  ): Promise<DoctorEntity> {
    const wanted = [...new Set(branchIds.filter(Boolean))];
    for (const branchId of wanted) {
      if (!ownerContext.branchToClinic.has(branchId)) {
        throw new ForbiddenException('This branch is not one of your facilities');
      }
    }
    const activeBranches = new Set((doctor.associations ?? []).filter((a: any) => a.isActive).map((a: any) => a.branchId));
    const activeClinics = new Set((doctor.associations ?? []).filter((a: any) => a.isActive).map((a: any) => a.branch?.clinicId ?? a.branch?.clinic?.id));
    // Plan check only for facilities he is not part of yet.
    for (const clinicId of new Set(wanted.map((b) => ownerContext.branchToClinic.get(b)!))) {
      if (activeClinics.has(clinicId)) continue;
      const sub = await this.subscriptionService.getSubscription(await this.billingRoot(clinicId));
      if (!sub || ![SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL].includes(sub.status)) {
        throw new ForbiddenException('An active subscription is required to add doctors.');
      }
      const effective = await this.subscriptionService.resolveEffectivePlan(await this.billingRoot(clinicId)).catch(() => null);
      const limit = effective?.maxDoctors ?? sub.plan?.maxDoctors ?? 1;
      if ((await this.findByClinic(clinicId)).length >= limit) {
        throw new ForbiddenException(
          `Limit reached: Your current plan (${sub.plan?.name || 'N/A'}) allows a maximum of ${limit} doctors Clinic-wide.`,
        );
      }
    }
    let changed = false;
    for (const branchId of wanted) {
      if (activeBranches.has(branchId)) continue;
      changed = (await this.doctorBranchAssociationRepository.ensureActiveLink(doctor.id, branchId)) || changed;
    }
    if (changed) {
      this.eventEmitter.emit('doctor.updated', { doctorId: doctor.id, ownerId: userId });
      try {
        await this.searchIndexer.reindexDoctorById(doctor.id);
      } catch (err) {
        this.logger.error(`Failed to index doctor ${doctor.id}`, err);
      }
    }
    return this.DoctorRepository.findOne(doctor.id);
  }

  async findAll(): Promise<DoctorEntity[]> {
    return this.DoctorRepository.findAll();
  }

  /** Doctors of every facility the caller owns / works at (no global listing). */
  async findForCaller(userId: string): Promise<DoctorEntity[]> {
    let ctx: OwnerContext;
    try {
      ctx = await this.resolveOwnerContext(userId);
    } catch {
      return [];
    }
    const ids = await this.DoctorRepository.findIdsByClinicIds([...ctx.clinicIds]);
    const doctors = await Promise.all(ids.map((id) => this.DoctorRepository.findOne(id)));
    return doctors.filter(Boolean) as DoctorEntity[];
  }

  async findByClinic(clinicId: string): Promise<DoctorEntity[]> {
    const doctorIds = await this.DoctorRepository.findIdsByClinicIds([
      clinicId,
    ]);
    if (doctorIds.length === 0) return [];
    // Return full doctor entities with relations for each matched doctor
    const doctors = await Promise.all(
      doctorIds.map((id) => this.DoctorRepository.findOne(id)),
    );
    return doctors.filter(Boolean) as DoctorEntity[];
  }

  async findByBranch(branchId: string): Promise<DoctorEntity[]> {
    const doctorIds = await this.DoctorRepository.findIdsByBranchIds([
      branchId,
    ]);
    if (doctorIds.length === 0) return [];
    const doctors = await Promise.all(
      doctorIds.map((id) => this.DoctorRepository.findOne(id)),
    );
    return doctors.filter(Boolean) as DoctorEntity[];
  }

  async findOne(id: string): Promise<DoctorEntity> {
    // Try finding by doctor ID directly first
    try {
      return await this.DoctorRepository.findOne(id);
    } catch (err) {
      // If not found by doctor ID, try searching by user ID
      const user = await this.userRepository.findOneById(id);
      if (user) {
        return this.DoctorRepository.findOneByUserId(user.id);
      }
      throw new NotFoundException('Doctor not found');
    }
  }

  async update(
    id: string,
    dto: UpdateDoctorDto,
    ownerId?: string,
  ): Promise<DoctorEntity> {
    const ownerContext = await this.resolveOwnerContext(ownerId);
    const existingDoctor = await this.DoctorRepository.findOneByUserId(id);
    if (!(await this.isDoctorOwnedByClinics(existingDoctor, ownerContext))) {
      throw new ForbiddenException('Doctor not assigned to your clinics');
    }

    const { branchIds, ...rest } = dto;

    // 🆕 UPDATED: Use primaryBranchId instead of primaryClinicId
    const primaryBranchId = this.resolvePrimaryBranchId(
      rest.primaryBranchId ?? existingDoctor.primaryBranchId,
      ownerContext,
    );

    const doctor = await this.DoctorRepository.update(id, {
      ...rest,
      primaryBranchId, // 🆕 UPDATED: Now using primaryBranchId
    } as UpdateDoctorDto);

    if (branchIds !== undefined || rest.primaryBranchId) {
      await this.syncDoctorBranchAssociations(
        doctor.id,
        primaryBranchId,
        branchIds ?? [],
        ownerContext,
        branchIds !== undefined,
      );
    }

    this.eventEmitter.emit('doctor.updated', {
      doctorId: doctor.id,
      ownerId,
    });

    // Auto-reindex
    try {
      await this.searchIndexer.reindexDoctorById(doctor.id);
    } catch (err) {
      this.logger.error(
        `Failed to reindex doctor ${doctor.id} after update: ${err.message}`,
      );
    }

    return doctor;
  }

  /**
   * Removes a doctor FROM THE CALLER'S FACILITIES. A doctor is a platform-wide
   * account that may work elsewhere: only the associations with the caller's
   * branches are deleted. The doctor record itself is deleted only when it was
   * never activated (pending invitation) and no other facility uses it.
   */
  async remove(id: string, ownerId?: string): Promise<void> {
    const ownerContext = await this.resolveOwnerContext(ownerId);
    const doctor = await this.findOne(id);
    if (!(await this.isDoctorOwnedByClinics(doctor, ownerContext))) {
      throw new ForbiddenException('Doctor not assigned to your clinics');
    }

    const ownBranchIds = [...ownerContext.branchToClinic.keys()];
    if (ownBranchIds.length) {
      await this.dataSource.query(
        `DELETE FROM doctor_branch_associations WHERE doctor_id = $1 AND branch_id = ANY($2::uuid[])`,
        [doctor.id, ownBranchIds],
      );
    }
    const remaining = await this.dataSource.query(
      `SELECT 1 FROM doctor_branch_associations WHERE doctor_id = $1 LIMIT 1`,
      [doctor.id],
    );
    const neverActivated = doctor.user && doctor.user.isActive === false;

    if (!remaining.length && neverActivated) {
      await this.DoctorRepository.remove(doctor.id);
      this.eventEmitter.emit('doctor.deleted', { doctorId: doctor.id });
      try {
        await this.searchIndexer.removeDoctorById(doctor.id);
      } catch (err) {
        this.logger.error(`Failed to remove doctor ${doctor.id} from index: ${err.message}`);
      }
      return;
    }

    // Still a doctor elsewhere: keep the account, detach the primary branch if it was ours.
    if (doctor.primaryBranchId && ownerContext.branchToClinic.has(doctor.primaryBranchId)) {
      await this.dataSource.query(`UPDATE doctor SET primary_branch_id = NULL WHERE id = $1`, [doctor.id]);
    }
    try {
      await this.searchIndexer.reindexDoctorById(doctor.id);
    } catch (err) {
      this.logger.error(`Failed to reindex doctor ${doctor.id}: ${err.message}`);
    }
  }

  async updateRaw(
    id: string,
    payload: Record<string, any>,
    ownerId?: string,
  ): Promise<DoctorEntity> {
    const ownerContext = await this.resolveOwnerContext(ownerId);
    const doctor = await this.findOne(id);
    if (!(await this.isDoctorOwnedByClinics(doctor, ownerContext))) {
      throw new ForbiddenException('Doctor not assigned to your clinics');
    }
    // Identity, verification and signature fields are never writable here.
    const {
      id: _id,
      userId: _u,
      user: _usr,
      isVerified: _v,
      verifiedAt: _va,
      signatureImageKey: _s,
      stampImageKey: _st,
      createdAt: _c,
      updatedAt: _up,
      ...safe
    } = payload ?? {};
    const updated = await this.DoctorRepository.update(
      doctor.id,
      safe as UpdateDoctorDto,
    );

    // Auto-reindex
    try {
      await this.searchIndexer.reindexDoctorById(id);
    } catch (err) {
      this.logger.error(
        `Failed to reindex doctor ${id} after raw update: ${err.message}`,
      );
    }

    return updated;
  }

  /**
   * Public doctor profile — no auth required.
   * Fetches doctor by ID and maps to sanitized DTO (no PII from user entity).
   */
  async getPublicDoctorProfile(
    doctorId: string,
  ): Promise<PublicDoctorProfileDto> {
    const doctor = await this.DoctorRepository.findWithBranches(doctorId);
    if (!doctor) throw new NotFoundException('Doctor not found');

    const u = doctor.user;
    // TODO: Decide if we want to hide inactive doctors from public profiles
    if (!u || !u.isActive)
      throw new NotFoundException('Doctor not found or inactive');
    const fullName = `${u.firstName} ${u.lastName}`;

    // Only places where patients book him: his work as radiologist / biologist in an imaging
    // center or a lab is not an appointment place.
    const bookable = (doctor.associations ?? []).filter(
      (a) => a.isActive && a.branch && !['RADIOLOGY', 'LABORATORY', 'PHARMACY'].includes((a.branch as any).clinic?.facilityType),
    );
    const schedules = await this.doctorAvailabilityRepository.findSchedulesForDoctor(doctor.id);
    const branches: PublicDoctorBranchDto[] = bookable.map((a) => this.mapAssociation(a, schedules));
    const bookableIds = new Set(bookable.map((a) => a.branchId));
    const cityBranch = bookableIds.has(doctor.primaryBranchId as any) ? doctor.primaryBranch : bookable[0]?.branch;
    const primaryCity = cityBranch?.wilaya ?? cityBranch?.commune ?? null;

    // Fetch reviews
    const reviews = await this.ratingRepository.findByDoctor(doctor.id);
    return {
      userId: u.id,
      id: doctor.id,
      fullName,
      specialization: doctor.specialization,
      subSpecializations: doctor.subSpecializations ?? [],
      languages: doctor.languages ?? [],
      rating: doctor.rating,
      ratingCount: doctor.ratingCount,
      isVerified: doctor.isVerified,
      isAvailable: doctor.isAvailable,
      bio: doctor.bio ?? null,
      education: doctor.education ?? null,
      certifications: doctor.certifications ?? null,
      yearsOfExperience: doctor.yearsOfExperience ?? null,
      profileImageUrl: doctor.user.profileImageUrl ?? null,
      primaryBranchCity: primaryCity,
      branches,
      availability: schedules.filter((x: any) => !x.branchId || bookableIds.has(x.branchId)),
      reviews: reviews.map((r) => ({
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt,
        user: {
          name: r.user ? r.user.name : '',
          profileImageUrl: r.user?.profileImageUrl ?? '',
        },
      })),
    };
  }

  private mapAssociation(
    a: DoctorBranchAssociationEntity,
    schedules: DoctorAvailabilityEntity[],
  ): PublicDoctorBranchDto {
    const b = a.branch;
    const c = b?.clinic;
    // Same rule as the bookable slots (his own days, else those of the branch)
    const ctx = {
      branch: b, doctorId: a.doctorId, queueSchedule: null,
      rows: schedules.filter((r) => r.branchId === b.id && (!c?.id || r.clinicId === c.id)),
    };
    const days = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, ...resolveWorkingDay(ctx, day) })).filter((d) => d.open);
    return {
      id: b.id,
      clinicId: c?.id ?? null,
      address: b.address,
      wilaya: b.wilaya ?? null,
      commune: b.commune ?? null,
      phoneNumber: b.phoneNumber ?? null,
      openingTime: b.openingTime,
      closingTime: b.closingTime,
      openDays: b.openDays ?? null,
      clinicName: c?.name ?? '',
      clinicSubdomain: c?.subdomain ?? '',
      clinicLogoUrl: c?.logoImageUrl ?? null,
      facilityType: (c as any)?.facilityType ?? null,
      associationType: a.associationType,
      consultationFee: a.consultationFee ? Number(a.consultationFee) : null,
      workingHours: a.workingHours ?? null,
      scheduleNeedsReset: a.scheduleNeedsReset ?? false,
      schedule: days.filter((d) => d.source === 'doctor').map((d) => ({
        day: d.day, start: d.start.slice(0, 5), end: d.end.slice(0, 5),
        breakStart: d.breaks?.[0]?.start.slice(0, 5) ?? null, breakEnd: d.breaks?.[0]?.end.slice(0, 5) ?? null,
      })),
      bookableDays: days.map((d) => d.day),
      bookingMode: pickBookingMode(a.bookingMode, b.appointmentPreferences?.bookingMode),
    };
  }

  private async syncDoctorBranchAssignments(
    doctorId: string,
    primaryClinicId: string,
    clinicBranchIds: string[],
    ownerContext: OwnerContext,
  ): Promise<void> {
    const assignments = this.buildAssignments(
      primaryClinicId,
      clinicBranchIds,
      ownerContext,
    );

    await this.doctorClinicRepository.replaceDoctorAssignments(
      doctorId,
      assignments,
    );
  }

  private buildAssignments(
    primaryClinicId: string,
    clinicBranchIds: string[],
    ownerContext: OwnerContext,
  ): Array<{ clinicId: string; clinicBranchId?: string }> {
    if (!clinicBranchIds?.length) {
      return [{ clinicId: primaryClinicId }];
    }

    const uniqueIds = [...new Set(clinicBranchIds)];
    const assignments: Array<{ clinicId: string; clinicBranchId?: string }> =
      [];

    for (const branchId of uniqueIds) {
      const branchClinicId = ownerContext.branchToClinic.get(branchId);
      if (!branchClinicId)
        throw new ForbiddenException('Clinic branch not found for this owner');

      assignments.push({ clinicId: branchClinicId, clinicBranchId: branchId });
    }

    if (
      !assignments.some(
        ({ clinicId, clinicBranchId }) =>
          clinicId === primaryClinicId && clinicBranchId === undefined,
      )
    ) {
      assignments.push({ clinicId: primaryClinicId });
    }

    return assignments;
  }

  private resolvePrimaryClinicId(
    requestedPrimary: string | undefined,
    ownerContext: OwnerContext,
  ): string {
    const primary = requestedPrimary ?? [...ownerContext.clinicIds][0];

    if (!ownerContext.clinicIds.has(primary))
      throw new ForbiddenException('Clinic not owned by this clinic owner');

    return primary;
  }

  private async syncDoctorBranchAssociations(
    doctorId: string,
    primaryBranchId: string,
    branchIds: string[],
    ownerContext: OwnerContext,
    useExactSelection = false,
  ): Promise<void> {
    const allBranchIds = useExactSelection
      ? [...new Set(branchIds)]
      : [...new Set([primaryBranchId, ...branchIds].filter(Boolean))];

    if (allBranchIds.length === 0) {
      throw new BadRequestException(
        'Doctor must be assigned to at least one branch',
      );
    }

    for (const branchId of allBranchIds) {
      if (!ownerContext.branchToClinic.has(branchId)) {
        throw new ForbiddenException(
          `Branch ${branchId} not owned by this clinic owner`,
        );
      }
    }

    let effectivePrimary = primaryBranchId;
    if (!allBranchIds.includes(effectivePrimary)) {
      effectivePrimary = allBranchIds[0];
      await this.DoctorRepository.updateByDoctorId(doctorId, {
        primaryBranchId: effectivePrimary,
      });
    }

    await this.doctorBranchAssociationRepository.replaceDoctorAssociations(
      doctorId,
      allBranchIds,
    );
  }

  // 🆕 NEW: Check if doctor is owned by clinics through branch associations
  private async isDoctorOwnedByClinics(
    doctor: DoctorEntity,
    ownerContext: OwnerContext,
  ): Promise<boolean> {
    // Check primary branch first
    if (doctor.primaryBranchId) {
      const primaryBranchClinicId = ownerContext.branchToClinic.get(
        doctor.primaryBranchId,
      );
      if (
        primaryBranchClinicId &&
        ownerContext.clinicIds.has(primaryBranchClinicId)
      ) {
        return true;
      }
    }

    // Check all branch associations
    const associations =
      await this.doctorBranchAssociationRepository.findByDoctorId(doctor.id);
    const clinicIdsFromAssociations = associations
      .map((assoc) => assoc.branch?.clinicId)
      .filter(Boolean);

    return clinicIdsFromAssociations.some((clinicId) =>
      ownerContext.clinicIds.has(clinicId!),
    );
  }

  private async resolveOwnerContext(userId?: string): Promise<OwnerContext> {
    const user = await this.userRepository.findOneById(userId);
    if (!user) {
      throw new ForbiddenException('User not found');
    }

    if (!user.id) {
      throw new ForbiddenException('Clinic admin context is required');
    }

    const owner = await this.clinicOwnerRepository.findOneById(user.id);
    // Facilities owned through facility_ownership (labs, radiology centers, hospitals) and the
    // internal departments of owned facilities (they have no legacy owner row).
    const extra: Array<{ clinic_id: string; branch_id: string }> = await this.dataSource.query(
      `SELECT c.id AS clinic_id, b.id AS branch_id
         FROM clinic c
         JOIN clinic_branch b ON b.clinic_id = c.id
        WHERE c.id IN (SELECT clinic_id FROM facility_ownership WHERE user_id = $1 AND is_active)
           OR c.parent_clinic_id IN (SELECT clinic_id FROM facility_ownership WHERE user_id = $1 AND is_active)
           OR c.parent_clinic_id IN (SELECT id FROM clinic WHERE owner_id = $2)`,
      [user.id, owner?.id ?? null],
    );
    if (owner?.clinics?.length || extra.length) {
      const clinicIds = new Set<string>();
      const branchToClinic = new Map<string, string>();
      (owner?.clinics ?? []).forEach((clinic) => {
        clinicIds.add(clinic.id);
        clinic.branches?.forEach((branch) => {
          branchToClinic.set(branch.id, clinic.id);
        });
      });
      for (const row of extra) {
        clinicIds.add(row.clinic_id);
        branchToClinic.set(row.branch_id, row.clinic_id);
      }
      return { owner: owner ?? ({ userId: user.id } as any), clinicIds, branchToClinic };
    }

    // Try resolving as clinic staff
    const staffRecords = await this.clinicStaffRepository.findByUser(user.id);

    if (staffRecords && staffRecords.length > 0) {
      const clinicIds = new Set<string>();
      const branchToClinic = new Map<string, string>();

      for (const record of staffRecords) {
        if ((record.status as string) !== 'ACTIVE') continue;
        clinicIds.add(record.clinicId);

        // Add branches from the direct clinicId
        const directBranches =
          await this.clinicBranchRepository.findAllByClinicId(record.clinicId);
        for (const branch of directBranches) {
          branchToClinic.set(branch.id, record.clinicId);
        }

        // Also add branches from staff_branch_associations (multi-branch staff)
        if (record.branchAssociations?.length) {
          for (const assoc of record.branchAssociations) {
            if (assoc.branch?.id && assoc.branch?.clinicId) {
              clinicIds.add(assoc.branch.clinicId);
              branchToClinic.set(assoc.branch.id, assoc.branch.clinicId);
            }
          }
        }
      }

      if (clinicIds.size > 0) {
        this.logger.debug(
          `[resolveOwnerContext] Staff fallback for userId=${user.id}: clinicIds=[${[...clinicIds].join(',')}] branches=[${[...branchToClinic.keys()].join(',')}]`,
        );
        return { owner: { userId: user.id }, clinicIds, branchToClinic };
      }
    }

    throw new NotFoundException('Clinic owner or staff not found');
  }

  // 🆕 UPDATED: Resolve primary branch ID instead of clinic ID
  private resolvePrimaryBranchId(
    requestedPrimary: string | undefined,
    ownerContext: OwnerContext,
  ): string {
    if (!requestedPrimary) {
      // Use first available branch from owner's clinics
      const firstBranch = Array.from(ownerContext.branchToClinic.keys())[0];
      if (!firstBranch) {
        throw new BadRequestException(
          'No branches available for this clinic owner',
        );
      }
      return firstBranch;
    }

    // Validate the requested primary branch belongs to owner
    if (!ownerContext.branchToClinic.has(requestedPrimary)) {
      this.logger.debug(
        `[resolvePrimaryBranchId] Branch ${requestedPrimary} not found in ownerContext. Known branches: [${[...ownerContext.branchToClinic.keys()].join(',')}]`,
      );
      throw new ForbiddenException(
        'Primary branch not owned by this clinic owner',
      );
    }

    return requestedPrimary;
  }

  // ==================== Onboarding / Invitation ====================

  async claimInvitation(dto: ClaimInvitationDto): Promise<any> {
    const user = await this.userRepository.findByInvitationToken(dto.token);
    if (!user) {
      throw new BadRequestException('Invalid or expired invitation token');
    }

    if (user.invitationExpiresAt && user.invitationExpiresAt < new Date()) {
      throw new BadRequestException('Invitation token has expired');
    }

    if (dto.firstName) user.firstName = dto.firstName;
    if (dto.lastName) user.lastName = dto.lastName;
    if (dto.phoneNumber) user.phoneNumber = dto.phoneNumber;
    if (dto.email) user.email = dto.email;

    if (!user.phoneNumber) {
      throw new BadRequestException(
        'Phone number is required to activate your account. Please provide your phone number.',
      );
    }
    if (!user.email) {
      throw new BadRequestException(
        'Email is required to activate your account. Please provide your email address.',
      );
    }

    user.isActive = true;
    user.invitationToken = null;
    user.invitationExpiresAt = null;

    const savedUser = await this.userRepository.save(user);
    // A doctor is also a patient: two profiles, one account
    await ensurePatientProfile(this.dataSource.manager, savedUser);

    const { otp, invitationToken, invitationExpiresAt, ...safeUser } =
      savedUser as any;
    return safeUser;
  }

  async getInvitationDetails(token: string): Promise<any> {
    const user = await this.userRepository.findByInvitationToken(token);
    if (!user) {
      throw new BadRequestException('Invalid or expired invitation token');
    }

    if (user.invitationExpiresAt && user.invitationExpiresAt < new Date()) {
      throw new BadRequestException('Invitation token has expired');
    }

    return {
      firstName: user.firstName,
      lastName: user.lastName,
      phoneNumber: user.phoneNumber,
      email: user.email,
    };
  }

  async activateDoctor(doctorId: string, adminId: string): Promise<any> {
    const doctor = await this.findOne(doctorId);
    const ownerContext = await this.resolveOwnerContext(adminId);

    if (!(await this.isDoctorOwnedByClinics(doctor, ownerContext))) {
      throw new ForbiddenException('Doctor not assigned to your clinics');
    }

    const user = doctor.user;
    if (user.isActive) {
      throw new BadRequestException('This doctor is already active');
    }

    user.isActive = true;
    user.invitationToken = null;
    user.invitationExpiresAt = null;
    await this.userRepository.save(user);

    return { message: 'Doctor activated successfully' };
  }

  async resendInvitation(doctorId: string, adminId: string): Promise<any> {
    const doctor = await this.findOne(doctorId);
    const ownerContext = await this.resolveOwnerContext(adminId);

    if (!(await this.isDoctorOwnedByClinics(doctor, ownerContext))) {
      throw new ForbiddenException('Doctor not assigned to your clinics');
    }

    const user = doctor.user;
    if (user.isActive) {
      throw new BadRequestException(
        'This doctor is already active — no invitation needed',
      );
    }

    const invitationToken = nanoid(32);
    const invitationExpiresAt = new Date();
    invitationExpiresAt.setDate(invitationExpiresAt.getDate() + 7);

    user.invitationToken = invitationToken;
    user.invitationExpiresAt = invitationExpiresAt;
    await this.userRepository.save(user);

    if (user.email) {
      const doctorName =
        `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || 'Docteur';
      this.otpService
        .sendInvitationEmail(user.email, doctorName, invitationToken)
        .catch((err) =>
          this.logger.error(
            `Failed to resend invitation email to ${user.email}: ${err.message}`,
          ),
        );
    }

    return {
      invitationToken,
      name: `${user.firstName} ${user.lastName}`,
    };
  }
  async rateDoctor(
    doctorId: string,
    userId: string,
    rating: number,
  ): Promise<DoctorEntity> {
    const doctor = await this.DoctorRepository.findOne(doctorId);
    if (!doctor) throw new NotFoundException('Doctor not found');

    const user = await this.userRepository.findOneById(userId);
    if (!user) throw new NotFoundException('User not found');

    // Check if user already rated this doctor
    const existingRating = await this.ratingRepository.findOne({
      where: { doctor: { id: doctorId }, user: { id: userId } },
    });
    if (existingRating) {
      existingRating.rating = rating;
      await this.ratingRepository.save(existingRating);
    } else {
      await this.ratingRepository.save({ doctor, user, rating });
      doctor.ratingCount += 1;
    }

    // Recalculate average rating
    const allRatings = await this.ratingRepository.findByDoctor(doctorId);
    doctor.rating =
      allRatings.length > 0
        ? allRatings.reduce((sum, r) => sum + r.rating, 0) / allRatings.length
        : 0;
    await this.DoctorRepository.save(doctor);
    return doctor;
  }
}
interface OwnerContext {
  owner: any;
  clinicIds: Set<string>;
  branchToClinic: Map<string, string>;
}
