import { AvailabilityService } from 'src/working_hours/availability.service';
import { settleQueuesForModeSwitch } from 'src/clinic_queue/queue-mode-switch';
import { applySchedulingSettings } from 'src/clinic_branch/scheduling-mode';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  InternalServerErrorException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { SubscriptionLifecycleService } from 'src/subscription/subscription-lifecycle.service';
import { SubscriptionStatus, clinic_type } from 'src/common/enum/all.enum';
import { ClinicEntity } from './entity/clinic.entity';
import { CreateClinicDto } from './dto/create-clinic.dto';
import { UpdateClinicDto } from './dto/update-clinic.dto';
import { ClinicRepository } from './clinic.repository';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { Request, Response } from 'express';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';
import { UpdateClinicBranchDto } from 'src/clinic_branch/dto/update-clinic_branch.dto';
import { CreateBranchDto } from 'src/clinic_branch/dto/create-clinic_branch.dto';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { FacilityOwnershipEntity } from 'src/clinic_owner/entity/facility_ownership.entity';
import { CreateChildFacilityDto } from './dto/create-child-facility.dto';
import { v4 as uuidv4 } from 'uuid';
import { ClinicSubscriptionEntity } from 'src/subscription/entity/clinic_subscription.entity';
import {
  ClinicNotFoundException,
  clinicOwnerReachedLImitException,
  ClinicOwnerNotFoundException,
} from 'src/common/exceptions/custom.exceptions';
import { ClinicStaffRepository } from 'src/clinic_staff/clinic_staff.repository';
import { StaffBranchAssociationRepository } from 'src/clinic_staff/staff_branch_association.repository';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import {
  role_type,
  ClinicMode,
  FacilityType,
  ROLE_TO_FACILITY_TYPE,
  ALL_CLINIC_ROLES,
} from 'src/common/enum/all.enum';
import { isOwnerRole } from 'src/common/ownership/owner-roles';
import { DataSource } from 'typeorm';
import { SearchIndexerService } from 'src/search/search.indexer.service';
import { error } from 'console';
import { REOPEN_DAYS } from './facility-archive.service';

@Injectable()
export class ClinicService {
  constructor(
    private readonly clinicRepository: ClinicRepository,
    private readonly clinicBranchRepository: ClinicBranchRepository,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
    private readonly clinicStaffRepository: ClinicStaffRepository,
    private readonly staffBranchAssociationRepository: StaffBranchAssociationRepository,
    @InjectRepository(DoctorBranchAssociationEntity)
    private readonly doctorBranchRepo: Repository<DoctorBranchAssociationEntity>,
    private readonly eventEmitter: EventEmitter2,
    private readonly dataSource: DataSource,
    private readonly searchIndexer: SearchIndexerService,
    private readonly subscriptionService: SubscriptionLifecycleService,
    private readonly availability: AvailabilityService,
  ) {}

  private readonly logger = new Logger(ClinicService.name);

  private normalizeTime(value?: string | null): string {
    if (!value) return '';
    return value.substring(0, 5);
  }

  private hasScheduleChanged(
    branch: ClinicBranchEntity,
    updates: Partial<
      Pick<
        ClinicBranchEntity,
        'openingTime' | 'closingTime' | 'openDays' | 'appointmentDuration'
      >
    >,
  ): boolean {
    return (
      (updates.openingTime !== undefined &&
        this.normalizeTime(updates.openingTime) !==
          this.normalizeTime(branch.openingTime)) ||
      (updates.closingTime !== undefined &&
        this.normalizeTime(updates.closingTime) !==
          this.normalizeTime(branch.closingTime)) ||
      (updates.openDays !== undefined &&
        JSON.stringify(updates.openDays) !== JSON.stringify(branch.openDays)) ||
      (updates.appointmentDuration !== undefined &&
        updates.appointmentDuration !== branch.appointmentDuration) ||
      this.slotPrefsChanged(branch.appointmentPreferences, (updates as any).appointmentPreferences)
    );
  }

  /** Slot length, patients per slot and the pause between slots shape the agenda. */
  private slotPrefsChanged(before: any, after: any): boolean {
    if (!after) return false;
    const keys = ['defaultSlotDuration', 'maxPatientsPerSlot', 'bufferTimeBetweenSlots'];
    return keys.some((k) => after[k] !== undefined && Number(after[k] || 0) !== Number(before?.[k] || 0));
  }

  async createClinicWithFirstBranch(
    createClinicDto: CreateClinicDto,
    request: Request,
  ): Promise<ClinicEntity> {
    this.logger.log(
      `Creating clinic with first branch for the user with ID: ${request.user.sub}`,
    );

    const result = await this.dataSource.transaction(async (manager) => {
      const clinic_owner = await this.clinicOwnerRepository.findOneById(
        request.user.sub,
      );
      if (!clinic_owner) {
        throw new ClinicOwnerNotFoundException();
      }
      if (clinic_owner.clinics.length >= clinic_owner.maxClinics) {
        throw new clinicOwnerReachedLImitException(
          'Clinic owner has reached the maximum number of clinics allowed',
        );
      }

      // We use the repositories but we should ideally use manager for transaction
      // However, if the repositories use the default connection, it might not be transactional
      // Let's assume for now we use manager to save entities directly if repositories aren't transaction-aware
      // Auto-infer facilityType from the owner's role — never trust the DTO for this
      const inferredFacilityType =
        ROLE_TO_FACILITY_TYPE[request.user.role as role_type] ??
        FacilityType.CLINIC;

      const clinic = manager.create(ClinicEntity, {
        id: uuidv4(),
        owner: clinic_owner,
        ownerId: clinic_owner.id,
        facilityType: inferredFacilityType,
        ...createClinicDto,
      });
      const savedClinic = await manager.save(ClinicEntity, clinic);

      // Branch creation logic (simplified version of Repository.createBranchAndAttachToAClinic)
      const { firstBranch } = createClinicDto;
      const branch = manager.create(ClinicBranchEntity, {
        id: uuidv4(),
        clinicId: savedClinic.id,
        clinic: savedClinic,
        address: firstBranch.address,
        acceptedInsurance: firstBranch.acceptedInsurance,
        appointmentDuration: firstBranch.appointmentDuration,
        commune: firstBranch.commune,
        email: firstBranch.email,
        isActive: firstBranch.isActive,
        latitude: firstBranch.latitude,
        longitude: firstBranch.longitude,
        phoneNumber: firstBranch.phoneNumber,
        wilaya: firstBranch.wilaya,
        isMainBranch: firstBranch.isMainBranch,
        openingTime: firstBranch.openingTime || '08:00',
        openDays: firstBranch.openDays,
        closingTime: firstBranch.closingTime || '17:00',
      });
      const savedBranch = await manager.save(ClinicBranchEntity, branch);

      clinic_owner.clinics.push(savedClinic);
      await manager.save(ClinicOwnerEntity, clinic_owner);

      // Create facility ownership record so the clinic appears in my-contexts and is switchable
      const ownership = manager.create(FacilityOwnershipEntity, {
        id: uuidv4(),
        userId: request.user.sub,
        clinicId: savedClinic.id,
        role: request.user.role || 'CLINIC_OWNER',
        isActive: true,
      });
      await manager.save(FacilityOwnershipEntity, ownership);

      return { savedClinic, savedBranch };
    });

    const { savedClinic, savedBranch } = result;

    // Post-transaction work
    this.eventEmitter.emit('clinic.created', {
      clinicId: savedClinic.id,
      clinicOwnerId: request.user.sub,
      facilityType: savedClinic.facilityType,
      isInternalDepartment: !!savedClinic.parentClinicId,
    });

    this.eventEmitter.emit('branch.created', {
      branchId: savedBranch.id,
      clinicId: savedClinic.id,
      clinicOwnerId: request.user.sub,
    });

    // Explicit reindexing
    try {
      await Promise.all([
        this.searchIndexer.reindexClinicById(savedClinic.id),
        this.searchIndexer.reindexBranchById(savedBranch.id, savedClinic.id),
      ]);
    } catch (err) {
      this.logger.error(
        `Failed to reindex clinic/branch after creation: ${err.message}`,
      );
    }

    return savedClinic;
  }

  async getChildFacilities(parentClinicId: string) {
    const rows = await this.dataSource.getRepository(ClinicEntity).find({
      where: { parentClinicId, isActive: true },
    });
    const closed = await this.availability.closedFacilities(rows.map((r) => r.id));
    // Where each department is (its main branch), so two departments can be told apart
    const places: Array<{ clinic_id: string; place: string | null }> = rows.length
      ? await this.dataSource.query(
          `SELECT DISTINCT ON (clinic_id) clinic_id,
                  NULLIF(concat_ws(' · ', NULLIF(commune, ''), NULLIF(address, '')), '') AS place
             FROM clinic_branch WHERE clinic_id = ANY($1)
            ORDER BY clinic_id, "isMainBranch" DESC NULLS LAST`,
          [rows.map((r) => r.id)],
        )
      : [];
    const placeOf = new Map(places.map((p) => [p.clinic_id, p.place]));
    const key = (r: ClinicEntity) => `${r.facilityType}|${String(r.name ?? '').trim().toLowerCase()}`;
    const seen = new Map<string, number>();
    for (const r of rows) seen.set(key(r), (seen.get(key(r)) ?? 0) + 1);
    return rows.map((r) =>
      Object.assign(r, {
        closed: closed.has(r.id),
        closedUntil: closed.get(r.id) ?? null,
        place: placeOf.get(r.id) ?? null,
        // another department of the same kind has the same name: the UI shows more to tell them apart
        duplicateName: (seen.get(key(r)) ?? 0) > 1,
      }),
    );
  }

  async createChildFacility(
    parentClinicId: string,
    ownerId: string,
    dto: CreateChildFacilityDto,
  ): Promise<ClinicEntity> {
    return await this.dataSource.transaction(async (manager) => {
      // 1. Verify owner owns the parent clinic
      // First try the new FacilityOwnership table
      const ownership = await manager.findOne(FacilityOwnershipEntity, {
        where: { userId: ownerId, clinicId: parentClinicId, isActive: true },
        relations: ['clinic'],
      });

      // Fallback: some older clinics were created before FacilityOwnership was introduced.
      // Check ClinicOwnerEntity → clinics relationship as a secondary check.
      let parentClinic = ownership?.clinic;
      if (!ownership) {
        const clinicOwner = await manager.findOne(ClinicOwnerEntity, {
          where: { userId: ownerId },
          relations: ['clinics'],
        });
        parentClinic = clinicOwner?.clinics?.find(
          (c) => c.id === parentClinicId,
        );
        if (!parentClinic) {
          throw new ForbiddenException('You do not own this parent facility.');
        }
      }

      // 2. (Optional) Validate that parentBranchId belongs to the parent clinic
      if (dto.parentBranchId) {
        const branch = await manager.findOne(ClinicBranchEntity, {
          where: { id: dto.parentBranchId, clinicId: parentClinicId },
        });
        if (!branch) {
          throw new BadRequestException(
            'The specified branch does not belong to this clinic.',
          );
        }
      }

      // A department is a lab / imaging / pharmacy unit of a top-level facility (no nesting).
      if (!['LABORATORY', 'PHARMACY', 'RADIOLOGY'].includes(String(dto.facilityType))) {
        throw new BadRequestException('A department is a laboratory, a radiology unit or a pharmacy');
      }
      const [parentRow] = await manager.query(
        'SELECT parent_clinic_id FROM clinic WHERE id = $1',
        [parentClinicId],
      );
      if (parentRow?.parent_clinic_id) {
        throw new BadRequestException('A department cannot have its own departments');
      }
      // Two departments of the same kind with the same name cannot be told apart by the
      // doctors ordering from them (orders went to the "other" lab named "labo").
      const [sameName] = await manager.query(
        `SELECT 1 FROM clinic
          WHERE parent_clinic_id = $1 AND facility_type::text = $2 AND "isActive" = true
            AND lower(btrim(name)) = lower(btrim($3))
          LIMIT 1`,
        [parentClinicId, String(dto.facilityType), String(dto.name ?? '')],
      );
      if (sameName) {
        throw new ConflictException({
          code: 'DEPARTMENT_NAME_TAKEN',
          message: 'A department of this kind already has this name',
        });
      }

      // 3. Check subscription plan limits for this facility type. The facility's subscription
      // row is locked so two requests at the same time cannot both pass the limit.
      await manager.query(
        'SELECT id FROM clinic_subscription WHERE clinic_id = $1 FOR UPDATE',
        [parentClinicId],
      );
      const subscription = await manager.findOne(ClinicSubscriptionEntity, {
        where: { clinicId: parentClinicId },
        relations: ['plan'],
      });
      if (!subscription?.plan) {
        throw new ForbiddenException('Your facility has no subscription: a department uses the facility plan');
      }
      const base = subscription.endDate ?? subscription.trialEndsAt;
      const graceEnd = base ? new Date(new Date(base).getTime() + (subscription.gracePeriodDays ?? 7) * 86400000) : null;
      if (
        !['ACTIVE', 'TRIAL', 'GRACE'].includes(String(subscription.status)) ||
        (graceEnd && graceEnd.getTime() < Date.now())
      ) {
        throw new ForbiddenException('Your subscription has expired. Please renew to add a department.');
      }

      if (subscription?.plan) {
        // Base plan + this facility's custom terms (clinic_plan_override)
        const plan =
          (await this.subscriptionService
            .resolveEffectivePlan(parentClinicId)
            .catch(() => null)) ?? subscription.plan;
        const facilityType = dto.facilityType;

        // Map facilityType → plan limit field
        const limitMap: Record<string, number | undefined> = {
          LABORATORY: plan.maxLaboratories,
          PHARMACY: plan.maxPharmacies,
          RADIOLOGY: plan.maxRadiologies,
        };

        const limit = limitMap[facilityType];

        if (limit !== undefined) {
          const existing = await manager.count(ClinicEntity, {
            // Inactive departments count too: they can be switched back on at any time.
            where: {
              parentClinicId,
              facilityType: dto.facilityType as any,
            },
          });

          if (existing >= limit) {
            throw new ForbiddenException(
              `Your subscription plan only allows ${limit} ${facilityType.toLowerCase()}(s). ` +
                `You already have ${existing}. Please upgrade your plan to add more.`,
            );
          }
        }
      }

      const clinicOwner = await manager.findOne(ClinicOwnerEntity, {
        where: { userId: ownerId },
      });

      // 4. Create the child ClinicEntity
      const childClinic = manager.create(ClinicEntity, {
        id: uuidv4(),
        name: dto.name,
        description: `${dto.facilityType} Department`,
        type: clinic_type.GENERAL, // Internal departments don't strictly use this
        subdomain: `internal-${uuidv4().substring(0, 8)}`,
        facilityType: dto.facilityType,
        parentClinicId,
        parentBranchId: dto.parentBranchId ?? null,
        ownerId: clinicOwner?.id ?? null,
        isActive: true,
        isVerified: parentClinic?.isVerified ?? false,
      });
      const savedChild = await manager.save(ClinicEntity, childClinic);

      // 4. Create default branch for the child: it sits in the parent's
      //    building — same address, position, phones and hours.
      const host =
        (dto.parentBranchId &&
          (await manager.findOne(ClinicBranchEntity, { where: { id: dto.parentBranchId } }))) ||
        (await manager.findOne(ClinicBranchEntity, {
          where: { clinicId: parentClinicId, isMainBranch: true },
        }));
      const defaultBranch = manager.create(ClinicBranchEntity, {
        id: uuidv4(),
        clinicId: savedChild.id,
        address: host?.address ?? 'Internal Department',
        wilaya: host?.wilaya ?? null,
        commune: host?.commune ?? null,
        latitude: host?.latitude ?? 0,
        longitude: host?.longitude ?? 0,
        phoneNumber: host?.phoneNumber ?? null,
        phones: host?.phones ?? null,
        isMainBranch: true,
        isActive: true,
        openingTime: host?.openingTime ?? '08:00',
        closingTime: host?.closingTime ?? '17:00',
        openDays: host?.openDays ?? undefined,
      } as any);
      await manager.save(ClinicBranchEntity, defaultBranch);

      // 5. Grant ownership to the parent owner
      const newOwnership = manager.create(FacilityOwnershipEntity, {
        id: uuidv4(),
        userId: ownerId,
        clinicId: savedChild.id,
        isActive: true,
      });
      await manager.save(FacilityOwnershipEntity, newOwnership);

      return savedChild;
    });
  }

  async getMyContexts(userId: string): Promise<any[]> {
    // Get all ownerships
    const ownerships = await this.dataSource
      .getRepository(FacilityOwnershipEntity)
      .find({
        where: { userId, isActive: true },
        relations: ['clinic', 'clinic.branches'],
      });

    // Get all staff assignments
    const staffAssignments = (await this.dataSource
      .getRepository('ClinicStaffEntity')
      .find({
        where: { userId },
        relations: ['clinic', 'clinic.branches'],
      })) as any[];

    const contexts: any[] = [];

    ownerships.forEach((o) => {
      const facilityType = o.clinic?.facilityType;
      const role =
        facilityType === 'CLINIC'
          ? 'CLINIC_OWNER'
          : facilityType === 'PHARMACY'
            ? 'PHARMACY_OWNER'
            : facilityType === 'LABORATORY'
              ? 'LAB_OWNER'
              : facilityType === 'RADIOLOGY'
                ? 'RADIOLOGY_OWNER'
                : facilityType === 'HOSPITAL'
                  ? 'HOSPITAL_OWNER'
                  : 'CLINIC_OWNER';

      contexts.push({
        facilityId: o.clinicId,
        facilityType,
        role,
        isOwner: true,
        clinic: {
          id: o.clinic?.id,
          name: o.clinic?.name,
          facilityType: o.clinic?.facilityType,
          parentClinicId: o.clinic?.parentClinicId,
          branches: o.clinic?.branches ?? [],
        },
      });
    });

    // Also check ClinicOwnerEntity so any clinic created previously without a FacilityOwnership row is included
    try {
      const clinicOwner = await this.clinicOwnerRepository.findOneById(userId);
      if (clinicOwner && clinicOwner.clinics) {
        for (const c of clinicOwner.clinics) {
          if (!ownerships.some((o) => o.clinicId === c.id)) {
            const fullClinic = await this.clinicRepository.findByIdWithBranches(
              c.id,
            );
            if (fullClinic) {
              const facilityType = fullClinic.facilityType ?? 'CLINIC';
              const role =
                facilityType === 'CLINIC'
                  ? 'CLINIC_OWNER'
                  : facilityType === 'PHARMACY'
                    ? 'PHARMACY_OWNER'
                    : facilityType === 'LABORATORY'
                      ? 'LAB_OWNER'
                      : facilityType === 'RADIOLOGY'
                        ? 'RADIOLOGY_OWNER'
                        : facilityType === 'HOSPITAL'
                          ? 'HOSPITAL_OWNER'
                          : 'CLINIC_OWNER';

              contexts.push({
                facilityId: fullClinic.id,
                facilityType,
                role,
                isOwner: true,
                clinic: {
                  id: fullClinic.id,
                  name: fullClinic.name,
                  facilityType: fullClinic.facilityType,
                  parentClinicId: fullClinic.parentClinicId,
                  branches: fullClinic.branches ?? [],
                },
              });
            }
          }
        }
      }
    } catch (e) {
      this.logger.warn(
        `Failed to fetch clinicOwner fallback contexts: ${e?.message}`,
      );
    }

    staffAssignments.forEach((s) => {
      if (s.status !== 'ACTIVE') return;
      // The owner also listed as staff of his own facility: one entry, the owner's.
      if (contexts.some((c) => c.isOwner && c.facilityId === s.clinicId)) return;
      contexts.push({
        facilityId: s.clinicId,
        facilityType: s.clinic?.facilityType,
        role: s.role,
        isOwner: false,
        clinic: {
          id: s.clinic?.id,
          name: s.clinic?.name,
          facilityType: s.clinic?.facilityType,
          parentClinicId: s.clinic?.parentClinicId,
          branches: s.clinic?.branches ?? [],
        },
      });
    });

    // Get doctor contexts: DoctorEntity linked to branches of clinics
    const doctorEntity = await this.dataSource
      .getRepository(DoctorEntity)
      .findOne({
        where: { userId },
      });

    if (doctorEntity) {
      const doctorBranchAssociations = await this.dataSource
        .getRepository(DoctorBranchAssociationEntity)
        .find({
          where: { doctorId: doctorEntity.id, isActive: true },
          relations: ['branch', 'branch.clinic'],
        });

      // Group by clinic, but only include branches the doctor is actually assigned to.
      // Claude's review correctly flagged the old code exposed ALL clinic branches,
      // not just the ones in doctor_branch_associations.
      const clinicBranchMap = new Map<
        string,
        { clinic: any; branches: any[] }
      >();
      doctorBranchAssociations.forEach((assoc) => {
        const clinicId = assoc.branch?.clinicId;
        const clinic = assoc.branch?.clinic;
        if (!clinicId || !clinic) return;

        if (!clinicBranchMap.has(clinicId)) {
          clinicBranchMap.set(clinicId, { clinic, branches: [] });
        }
        clinicBranchMap.get(clinicId)!.branches.push(assoc.branch);
      });

      clinicBranchMap.forEach(({ clinic, branches }, clinicId) => {
        // An owner who is also a doctor of his own facility keeps ONE entry, "owner & doctor"
        // (2026-12: also clinics / hospitals). His doctor pages open from the clinic portal
        // (the doctor session is selected on the fly: auth selectContext accepts DOCTOR there).
        const ownerCtx = contexts.find((c) => c.isOwner && c.facilityId === clinicId);
        if (ownerCtx && ['RADIOLOGY', 'LABORATORY', 'CLINIC', 'HOSPITAL'].includes(clinic?.facilityType ?? 'CLINIC')) {
          ownerCtx.isAlsoDoctor = true;
          ownerCtx.doctorId = doctorEntity.id;
          return;
        }
        contexts.push({
          facilityId: clinicId,
          facilityType: clinic?.facilityType ?? 'CLINIC',
          role: 'DOCTOR',
          isOwner: false,
          doctorId: doctorEntity.id,
          clinic: {
            id: clinic?.id,
            name: clinic?.name,
            facilityType: clinic?.facilityType,
            parentClinicId: clinic?.parentClinicId,
            // Only the branches this doctor is actually assigned to
            branches,
          },
        });
      });
    }

    // Deduplicate by (facilityId + role) — a user can legitimately hold
    // different roles at the same facility (e.g. CLINIC_OWNER + DOCTOR),
    // and can be CLINIC_OWNER at multiple different facilities.
    // Do NOT deduplicate by role alone — that collapses multi-clinic users to one entry.
    const seen = new Set<string>();
    const deduped: any[] = [];
    contexts.forEach((c) => {
      const key = `${c.facilityId}::${c.role}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduped.push(c);
      }
    });
    // Personal health space: every account is also a patient (no facility).
    if (deduped.length) {
      deduped.unshift({
        facilityId: null,
        facilityName: null,
        facilityType: 'PERSONAL',
        role: 'PATIENT',
        personal: true,
      });
    }
    return deduped;
  }

  async updateBranch(
    clinicId: string,
    branchId: string,
    updateBranchDto: UpdateClinicBranchDto,
    request: Request,
  ): Promise<ClinicBranchEntity> {
    const updatedBranch = await this.dataSource.transaction(async (manager) => {
      const clinic_owner = await this.clinicOwnerRepository.findOneById(
        request.user.sub,
      );
      if (!clinic_owner) {
        throw new ClinicOwnerNotFoundException();
      }
      const clinic = await this.clinicRepository.findOneById(
        clinicId,
        clinic_owner.id,
      );
      if (!clinic) {
        throw new ClinicNotFoundException();
      }

      const branch = await manager.findOne(ClinicBranchEntity, {
        where: { id: branchId },
      });
      if (!branch) {
        throw new Error('Branch not found');
      }

      // Check if schedule-affecting properties changed
      const scheduleChanged = this.hasScheduleChanged(branch, updateBranchDto);

      // Update branch fields
      const { schedulingMode, branchQueueSettings, ...plainFields } = updateBranchDto as any;
      // Changing the agenda mode moves the upcoming bookings into the new book: that
      // goes through POST /appointment/branch/:id/book (staff pick doctors), not here.
      if ((schedulingMode === 'SHARED' || schedulingMode === 'PER_DOCTOR') && schedulingMode !== branch.schedulingMode) {
        const [booked] = await manager.query(
          `SELECT count(*)::int AS n FROM appointment a
             JOIN appointment_slot s ON s.id = a.slot_id JOIN appointment_day d ON d.id = s.appointment_day_id
            WHERE d.branch_id = $1 AND d.date >= CURRENT_DATE
              AND (a.status IN ('PENDING', 'CONFIRMED', 'BOOKED', 'RESCHEDULED')
                   -- marked by an earlier switch: switching back may give them their time again
                   OR (a.status = 'NEEDS_RESCHEDULING'
                       AND a."rescheduledReason" IN ('No doctor chosen for the new agenda', 'Time not free in the new agenda')))`,
          [branchId],
        );
        if (booked?.n) {
          throw new HttpException(
            { code: 'BOOK_MERGE_REQUIRED', message: 'Upcoming appointments must be moved to the new agenda', count: booked.n },
            HttpStatus.CONFLICT,
          );
        }
        // The queue layout follows the mode: empty queues of the old layout close
        // now, waiting patients are carried over after commit (branch.mode.changed).
        await settleQueuesForModeSwitch(manager, branchId, schedulingMode);
      }
      Object.assign(branch, plainFields);
      const modeBefore = branch.schedulingMode;
      applySchedulingSettings(branch, { schedulingMode, branchQueueSettings });
      const modeChanged = modeBefore !== branch.schedulingMode;
      const savedBranch = await manager.save(ClinicBranchEntity, branch);

      // Hours changed: rebuilt automatically after commit (branch.schedule.changed),
      // only for doctors who follow the clinic hours.
      (savedBranch as any).__scheduleChanged = scheduleChanged;
      (savedBranch as any).__modeChanged = modeChanged;

      // We might need to update the clinic/owner if they have cached branch data
      // But usually, it's enough to save the branch itself.
      // Re-saving clinic just to be sure if there's logic tied to it
      await manager.save(ClinicEntity, clinic);

      return savedBranch;
    });

    this.eventEmitter.emit('branch.updated', {
      branchId,
      clinicId,
      clinicOwnerId: request.user.sub,
    });
    if ((updatedBranch as any).__modeChanged) {
      delete (updatedBranch as any).__modeChanged;
      this.eventEmitter.emit('branch.mode.changed', { branchId, clinicId, mode: updatedBranch.schedulingMode });
    } else {
      delete (updatedBranch as any).__modeChanged;
    }
    if ((updatedBranch as any).__scheduleChanged) {
      delete (updatedBranch as any).__scheduleChanged;
      this.eventEmitter.emit('branch.schedule.changed', { branchId, clinicId });
    }

    // Post-commit reindexing
    try {
      await this.searchIndexer.reindexBranchById(branchId, clinicId);
    } catch (err) {
      this.logger.error(
        `Failed to reindex branch after update: ${err.message}`,
      );
    }

    return updatedBranch;
  }
  async createBranch(
    clinicId: string,
    createBranchDto: CreateBranchDto,
    request: Request,
  ): Promise<ClinicBranchEntity> {
    const branch = await this.dataSource.transaction(async (manager) => {
      const clinic_owner = await this.clinicOwnerRepository.findOneById(
        request.user.sub,
      );
      if (!clinic_owner) {
        throw new error('Clinic owner not found from createBranch');
      }

      const clinic = await this.clinicRepository.findOneById(
        clinicId,
        clinic_owner.id,
      );
      if (!clinic) {
        throw new ClinicNotFoundException('Clinic not found');
      }

      // Strict subscription check
      const sub = await this.subscriptionService.getSubscription(clinicId);
      if (
        !sub ||
        ![SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL].includes(
          sub.status,
        )
      ) {
        throw new ForbiddenException(
          'A valid active subscription is required to add more branches',
        );
      }

      const currentBranches =
        clinic_owner.clinics.find((c) => c.id === clinicId)?.branches || [];
      // Base plan + this facility's custom terms (clinic_plan_override)
      const effective = await this.subscriptionService
        .resolveEffectivePlan(clinicId)
        .catch(() => null);
      const branchLimit =
        effective?.maxBranches ?? sub.plan?.maxBranches ?? 1; // Default to 1 if plan somehow missing limit

      if (currentBranches.length >= branchLimit) {
        throw new ForbiddenException(
          `Clinic has reached the limit of ${branchLimit} branches allowed for your current plan (${sub.plan?.name || 'N/A'})`,
        );
      }

      const newBranch = manager.create(ClinicBranchEntity, {
        id: uuidv4(),
        clinicId,
        clinic,
        address: createBranchDto.address,
        acceptedInsurance: createBranchDto.acceptedInsurance,
        appointmentDuration: createBranchDto.appointmentDuration,
        commune: createBranchDto.commune,
        email: createBranchDto.email,
        isActive: createBranchDto.isActive,
        latitude: createBranchDto.latitude,
        longitude: createBranchDto.longitude,
        phoneNumber: createBranchDto.phoneNumber,
        wilaya: createBranchDto.wilaya,
        isMainBranch: createBranchDto.isMainBranch,
        openingTime: createBranchDto.openingTime || '08:00',
        openDays: createBranchDto.openDays,
        closingTime: createBranchDto.closingTime || '17:00',
      });
      const savedBranch = await manager.save(ClinicBranchEntity, newBranch);

      clinic.branches.push(savedBranch);
      await manager.save(ClinicEntity, clinic);

      return savedBranch;
    });

    // Emit event for branch creation chat
    this.eventEmitter.emit('branch.created', {
      branchId: branch.id,
      clinicId,
      clinicOwnerId: request.user.sub,
    });

    // Post-commit reindexing
    try {
      await this.searchIndexer.reindexBranchById(branch.id, clinicId);
    } catch (err) {
      this.logger.error(
        `Failed to reindex branch after creation: ${err.message}`,
      );
    }

    return branch;
  }
  /** Facilities the user owns: legacy clinic_owner.clinics + facility_ownership rows. */
  private async findOwnedClinics(userId: string): Promise<ClinicEntity[]> {
    const clinicOwner = await this.clinicOwnerRepository.findOneById(userId);
    const clinics: ClinicEntity[] = [...(clinicOwner?.clinics ?? [])];
    const seen = new Set(clinics.map((c) => c.id));
    const rows: Array<{ clinic_id: string }> = await this.dataSource.query(
      `SELECT clinic_id FROM facility_ownership WHERE user_id = $1 AND is_active = true`,
      [userId],
    );
    for (const r of rows) {
      if (seen.has(r.clinic_id)) continue;
      const clinic = await this.clinicRepository.findByIdWithBranches(r.clinic_id);
      if (clinic) {
        clinics.push(clinic);
        seen.add(clinic.id);
      }
    }
    return clinics;
  }

  /**
   * Clinics and branches a staff member may access (primary branch + associations).
   */
  private async findClinicsForStaffUser(
    userId: string,
  ): Promise<ClinicEntity[]> {
    const staffRecords = await this.clinicStaffRepository.findByUser(userId);
    if (!staffRecords.length) {
      throw new NotFoundException('No clinic association found for this user');
    }

    const clinicsMap = new Map<string, ClinicEntity>();
    const loadedByClinicId = new Map<string, ClinicEntity>();

    for (const staff of staffRecords) {
      const associations =
        await this.staffBranchAssociationRepository.findByStaffId(staff.id);
      const isClinicWide = !staff.branchId && associations.length === 0;

      if (isClinicWide) {
        const clinic = await this.clinicRepository.findByIdWithBranches(
          staff.clinicId,
        );
        if (clinic) clinicsMap.set(clinic.id, clinic);
        continue;
      }

      const allowedBranchIds = new Set<string>();
      if (staff.branchId) allowedBranchIds.add(staff.branchId);
      for (const a of associations) {
        if (a.branchId) allowedBranchIds.add(a.branchId);
      }
      if (!allowedBranchIds.size) continue;

      const branches = await this.clinicBranchRepository.findByIds([
        ...allowedBranchIds,
      ]);

      for (const branch of branches) {
        if (!branch?.clinicId) continue;

        if (!loadedByClinicId.has(branch.clinicId)) {
          const loaded = await this.clinicRepository.findByIdWithBranches(
            branch.clinicId,
          );
          if (!loaded) continue;
          loadedByClinicId.set(branch.clinicId, loaded);
        }

        const loaded = loadedByClinicId.get(branch.clinicId)!;
        let clinic = clinicsMap.get(branch.clinicId);
        if (!clinic) {
          clinic = { ...loaded, branches: [] };
          clinicsMap.set(branch.clinicId, clinic);
        }

        if (!clinic.branches.some((b) => b.id === branch.id)) {
          const fullBranch =
            loaded.branches?.find((b) => b.id === branch.id) ?? branch;
          clinic.branches.push(fullBranch);
        }
      }
    }

    return Array.from(clinicsMap.values());
  }

  /**
   * Show each facility's real limits and features: base plan + its custom
   * terms (clinic_plan_override). Response-only copy; nothing is saved.
   */
  private async withEffectivePlans(clinics: ClinicEntity[]): Promise<ClinicEntity[]> {
    await Promise.all(
      (clinics || []).map(async (c: any) => {
        if (!c?.subscription?.plan) return;
        const eff = await this.subscriptionService
          .resolveEffectivePlan(c.id)
          .catch(() => null);
        if (!eff) return;
        c.subscription.plan = {
          ...c.subscription.plan,
          maxDoctors: eff.maxDoctors,
          maxBranches: eff.maxBranches,
          maxPharmacies: eff.maxPharmacies,
          maxLaboratories: eff.maxLaboratories,
          maxRadiologies: eff.maxRadiologies,
          features: eff.features,
          hasCustomTerms: eff.hasOverride,
        };
      }),
    );
    return clinics;
  }

  /**
   * Facilities of the user, without closed ones; their branches without closed
   * ones. Owners also get `closedBranches` (Manage page: reopen within 90 days).
   */
  async findAllClinics(request: Request): Promise<ClinicEntity[]> {
    const role = (request.user as any).activeRole ?? request.user.role;
    const owner = isOwnerRole(role);
    return (await this.findAllClinicsIncludingClosed(request))
      .filter((c) => !c.closedAt)
      .map((c) => {
        const all = c.branches ?? [];
        if (owner) {
          (c as any).closedBranches = all
            .filter((b) => b.closedAt)
            .map((b) => ({
              id: b.id,
              name: [b.address, b.commune, b.wilaya].filter(Boolean).join(', '),
              closedAt: b.closedAt,
              closeReason: b.closeReason,
              reopenUntil: new Date(new Date(b.closedAt!).getTime() + REOPEN_DAYS * 86400000),
            }));
        }
        c.branches = all.filter((b) => !b.closedAt);
        return c;
      });
  }

  private async findAllClinicsIncludingClosed(request: Request): Promise<ClinicEntity[]> {
    const userId = request.user.sub;
    // The session's role wins: an owner approved on a patient/doctor account keeps
    // user.role PATIENT/DOCTOR, and a hospital owner may be HOSPITAL_OWNER.
    const userRole = (request.user as any).activeRole ?? request.user.role;

    // Owner path — owner role, or no work role at all but owns facilities.
    const isStaffOrDoctorSession =
      userRole === role_type.DOCTOR ||
      (!isOwnerRole(userRole) &&
        (ALL_CLINIC_ROLES as string[]).includes(userRole));
    if (!isStaffOrDoctorSession) {
      const owned = await this.findOwnedClinics(userId);
      if (owned.length || isOwnerRole(userRole)) {
        if (!owned.length) throw new NotFoundException('Clinic owner not found');
        return this.withEffectivePlans(owned);
      }
    }

    // Doctor path — find clinics via branch associations
    if (userRole === role_type.DOCTOR) {
      const associations = await this.doctorBranchRepo.find({
        where: { doctor: { userId } },
        relations: ['branch', 'branch.clinic'],
      });
      const clinicIds = new Set<string>();
      for (const a of associations) {
        if (a.branch?.clinic) clinicIds.add(a.branch.clinic.id);
      }
      // Reload clinics with branches relation
      const clinics: ClinicEntity[] = [];
      for (const id of clinicIds) {
        const clinic = await this.clinicRepository.findByIdWithBranches(id);
        if (clinic) clinics.push(clinic);
      }
      return clinics;
    }

    // Staff path (NURSE, RECEPTIONIST, CLINIC_ADMIN, etc.)
    return this.findClinicsForStaffUser(userId);
  }

  /** Branches of a facility the user may see, without closed ones. */
  async findAllBranches(request: Request, clinic_id: string): Promise<ClinicBranchEntity[]> {
    return (await this.findAllBranchesIncludingClosed(request, clinic_id)).filter((b) => !b?.closedAt);
  }

  private async findAllBranchesIncludingClosed(
    request: Request,
    clinic_id: string,
  ): Promise<ClinicBranchEntity[]> {
    const userId = request.user.sub;
    const userRole = request.user.role;

    // Clinic owner - return all branches
    if (
      [
        'CLINIC_OWNER',
        'PHARMACY_OWNER',
        'LAB_OWNER',
        'RADIOLOGY_OWNER',
      ].includes(userRole)
    ) {
      const clinic_owner = await this.clinicOwnerRepository.findOneById(userId);
      if (!clinic_owner) throw new NotFoundException('Clinic owner not found');
      const clinic = await this.clinicRepository.findOneById(
        clinic_id,
        clinic_owner.id,
      );
      if (!clinic) throw new NotFoundException('Clinic not found');
      return clinic.branches;
    }

    // Doctor — return branches they're associated with in that clinic
    if (userRole === role_type.DOCTOR) {
      const associations = await this.doctorBranchRepo.find({
        where: { doctor: { userId }, branch: { clinicId: clinic_id } },
        relations: ['branch'],
      });
      return associations.map((a) => a.branch).filter(Boolean);
    }

    // Staff — return branches they work in (or all clinic branches if clinic-wide)
    const staffRecords = await this.clinicStaffRepository.findByUser(userId);
    const staffInClinic = staffRecords.filter((s) => s.clinicId === clinic_id);
    if (!staffInClinic.length)
      throw new NotFoundException('No access to this clinic');

    const branchIdSet = new Set<string>();
    let hasClinicWide = false;

    for (const s of staffInClinic) {
      const associations =
        await this.staffBranchAssociationRepository.findByStaffId(s.id);
      if (!s.branchId && associations.length === 0) {
        hasClinicWide = true;
        break;
      }
      if (s.branchId) branchIdSet.add(s.branchId);
      associations.forEach((a) => branchIdSet.add(a.branchId));
    }

    const clinic = await this.clinicRepository.findByIdWithBranches(clinic_id);
    if (!clinic) throw new NotFoundException('Clinic not found');

    if (hasClinicWide) {
      return clinic.branches;
    }

    return clinic.branches.filter((b) => branchIdSet.has(b.id));
  }

  async findOneById(id: string, request: Request): Promise<ClinicEntity> {
    // Same memberships as the context switcher: owned facility (FacilityOwnership or legacy
    // clinic_owner), a department of an owned facility, or a facility where the user is staff.
    const clinic = await this.dataSource.getRepository(ClinicEntity).findOne({
      where: { id },
      relations: ['branches', 'subscription', 'subscription.plan'],
    });
    if (!clinic) throw new NotFoundException('Clinic not found');
    const contexts = await this.getMyContexts(request.user.sub);
    const allowed = contexts.some(
      (c) =>
        c.facilityId === id ||
        (c.isOwner && clinic.parentClinicId && c.facilityId === clinic.parentClinicId),
    );
    if (!allowed) throw new NotFoundException('Clinic not found');
    return clinic;
  }

  /**
   * Imaging gateway liveness for the facility's staff (worklist header).
   * Returns status fields only, never credentials.
   */
  async getAgentStatus(id: string) {
    const clinic = await this.dataSource.getRepository(ClinicEntity).findOne({
      where: { id },
      select: ['id', 'facilityConfig'],
    });
    if (!clinic) throw new NotFoundException('Clinic not found');
    const cfg = clinic.facilityConfig ?? {};
    return {
      id: clinic.id,
      facilityConfig: {
        agentStatus: cfg.agentStatus ?? null,
        agentLastHeartbeatAt: cfg.agentLastHeartbeatAt ?? null,
        agentDesiredState: cfg.agentDesiredState ?? 'ACTIVE',
        agentInstalled: !!cfg.dicomSecretHash,
      },
    };
  }

  async updateClinic(
    clinicId: string,
    userId: string,
    dto: UpdateClinicDto,
  ): Promise<ClinicEntity> {
    let rescheduleBranchId: string | null = null;
    const updated = await this.dataSource.transaction(async (manager) => {
      const clinic_owner = await this.clinicOwnerRepository.findOneById(userId);
      if (!clinic_owner) {
        throw new Error('Clinic owner not found');
      }
      const clinic = await manager.findOne(ClinicEntity, {
        where: { id: clinicId, ownerId: clinic_owner.id },
        relations: ['branches'],
      });
      if (!clinic) {
        throw new Error('Clinic not found');
      }

      // If firstBranch is provided, update the main branch
      if (dto.firstBranch) {
        const mainBranch =
          clinic.branches?.find((b) => b.isMainBranch) || clinic.branches?.[0];
        if (mainBranch) {
          const scheduleChanged = this.hasScheduleChanged(
            mainBranch,
            dto.firstBranch,
          );
          Object.assign(mainBranch, dto.firstBranch);
          await manager.save(ClinicBranchEntity, mainBranch);

          if (scheduleChanged) {
            // Rebuilt automatically after commit (branch.schedule.changed).
            rescheduleBranchId = mainBranch.id;
          }
        }
        delete dto.firstBranch;
      }

      Object.assign(clinic, dto);
      return await manager.save(ClinicEntity, clinic);
    });

    this.eventEmitter.emit('clinic.updated', {
      clinicId: updated.id,
      clinicOwnerId: userId,
    });
    if (rescheduleBranchId) {
      this.eventEmitter.emit('branch.schedule.changed', { branchId: rescheduleBranchId, clinicId: updated.id });
    }

    // Post-commit reindexing
    try {
      await this.searchIndexer.reindexClinicById(updated.id);
    } catch (err) {
      this.logger.error(
        `Failed to reindex clinic after update: ${err.message}`,
      );
    }

    return updated;
  }

  async upgradeToFullClinic(
    clinicId: string,
    userId: string,
  ): Promise<ClinicEntity> {
    const updated = await this.dataSource.transaction(async (manager) => {
      const clinic_owner = await this.clinicOwnerRepository.findOneById(userId);
      if (!clinic_owner) {
        throw new Error('Clinic owner not found');
      }
      const clinic = await manager.findOne(ClinicEntity, {
        where: { id: clinicId, ownerId: clinic_owner.id },
      });
      if (!clinic) {
        throw new Error('Clinic not found or you do not own it');
      }

      if (clinic.mode === ClinicMode.FULL) {
        return clinic;
      }

      clinic.mode = ClinicMode.FULL;
      // You could update maxDoctors / maxBranches here or let Subscription module handles limits.
      // Default limits for full clinic (can be overridden by sub system)
      clinic.maxBranches = Math.max(clinic.maxBranches, 3);

      return await manager.save(ClinicEntity, clinic);
    });

    this.eventEmitter.emit('clinic.upgraded', {
      clinicId: updated.id,
      clinicOwnerId: userId,
    });

    try {
      await this.searchIndexer.reindexClinicById(updated.id);
    } catch (err) {
      this.logger.error(
        `Failed to reindex clinic after upgrade: ${err.message}`,
      );
    }

    return updated;
  }

  /**
   * Removes a facility row for good. Called by FacilityArchiveService.deleteFacility
   * once it checked ownership and that nothing (patients, visits…) points at it.
   */
  async hardDeleteClinic(id: string, userId?: string): Promise<void> {
    const branchIds: string[] = (
      await this.dataSource.query(`SELECT id FROM clinic_branch WHERE clinic_id = $1`, [id])
    ).map((r: { id: string }) => r.id);
    await this.dataSource.transaction(async (manager) => {
      await manager.delete(ClinicEntity, id);
    });
    this.eventEmitter.emit('clinic.deleted', { clinicId: id, clinicOwnerId: userId, branchIds });
    try {
      await this.searchIndexer.removeClinicById(id, branchIds);
    } catch (err) {
      this.logger.error(`Failed to remove clinic from index: ${err.message}`);
    }
  }

  async uploadImage(
    type: string,
    id: string,
    file: string,
    UserId: string,
    imageType: 'logo' | 'banner',
  ): Promise<{ publicUrl: string; previousUrl?: string | null }> {
    // Validate file
    if (!file) {
      throw new BadRequestException('No file uploaded');
    }
    let previousUrl: string | null = null;
    const owner = await this.clinicOwnerRepository.findOneById(UserId);
    if (!owner) {
      throw new NotFoundException('Clinic owner not found');
    }
    if (type === 'clinic') {
      const clinic = await this.clinicRepository.findOneById(id, owner.id);
      if (!clinic) {
        throw new NotFoundException('Clinic not found');
      }
      // Verify ownership
      if (clinic.ownerId !== owner.id) {
        throw new ForbiddenException('You do not own this clinic');
      }
      previousUrl = (imageType === 'logo' ? clinic.logoImageUrl : clinic.bannerImageUrl) ?? null;
      if (imageType === 'logo') {
        clinic.logoImageUrl = file;
      } else {
        clinic.bannerImageUrl = file;
      }
      await this.clinicRepository.save(clinic);

      // Explicit reindexing
      try {
        await this.searchIndexer.reindexClinicById(clinic.id);
      } catch (err) {
        this.logger.error(
          `Failed to reindex clinic after image upload: ${err.message}`,
        );
      }
    } else if (type === 'branch') {
      const branch = await this.clinicBranchRepository.findById(id);
      if (!branch) {
        throw new NotFoundException('Branch not found');
      }
      if (branch.clinic.ownerId !== owner.id) {
        throw new ForbiddenException(
          'You do not own the clinic of this branch',
        );
      }
      previousUrl = (imageType === 'logo' ? branch.logoImageUrl : branch.bannerImageUrl) ?? null;
      if (imageType === 'logo') {
        branch.logoImageUrl = file;
      } else {
        branch.bannerImageUrl = file;
      }
      await this.clinicBranchRepository.save(branch);

      // Explicit reindexing
      try {
        await this.searchIndexer.reindexBranchById(branch.id, branch.clinicId);
      } catch (err) {
        this.logger.error(
          `Failed to reindex branch after image upload: ${err.message}`,
        );
      }
    } else {
      throw new BadRequestException(
        'Invalid type. Must be "clinic" or "branch"',
      );
    }

    return { publicUrl: file, previousUrl };
  }

  async searchPartnerFacilities(type: string, q?: string) {
    const kind = String(type || '').toUpperCase();
    if (!['RADIOLOGY', 'LABORATORY', 'PHARMACY'].includes(kind)) {
      throw new BadRequestException('type must be RADIOLOGY, LABORATORY or PHARMACY');
    }
    const term = (q || '').trim().slice(0, 80);
    const fold = (e: string) =>
      `translate(lower(coalesce(${e}, '')), 'àâäáãéèêëíìîïóòôöõúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn')`;
    const rows: any[] = await this.dataSource.query(
      `SELECT c.id, c.name, c.facility_type AS "facilityType", p.name AS "parentName",
              b.id AS "branchId", b.address, b.commune, b.wilaya
         FROM clinic c
         LEFT JOIN clinic p ON p.id = c.parent_clinic_id
         LEFT JOIN LATERAL (
           SELECT id, address, commune, wilaya FROM clinic_branch
            WHERE clinic_id = c.id ORDER BY "isMainBranch" DESC NULLS LAST LIMIT 1
         ) b ON true
        WHERE c.facility_type = $1 AND c."isActive" IS NOT FALSE
          AND ($2 = '' OR ${fold('c.name')} LIKE '%' || ${fold('$2')} || '%'
               OR ${fold('p.name')} LIKE '%' || ${fold('$2')} || '%'
               OR ${fold('b.commune')} LIKE '%' || ${fold('$2')} || '%'
               OR ${fold('b.wilaya')} LIKE '%' || ${fold('$2')} || '%')
        ORDER BY c.name ASC
        LIMIT 30`,
      [kind, term],
    );
    // closed facilities stay listed (so the doctor understands) but cannot be picked
    const closed = await this.availability.closedFacilities(rows.map((r) => r.id));
    return rows.map((r) => ({
      ...r,
      closed: closed.has(r.id),
      closedUntil: closed.get(r.id) ?? null,
    }));
  }

  async findByFacilityType(
    type: string,
    filters: { search?: string; wilaya?: string },
  ) {
    const qb = this.dataSource
      .getRepository(ClinicEntity)
      .createQueryBuilder('clinic')
      .where('clinic.facilityType = :type', { type });

    if (filters.search) {
      qb.andWhere('clinic.name ILIKE :search', {
        search: `%${filters.search}%`,
      });
    }

    if (filters.wilaya) {
      qb.andWhere('clinic.wilaya = :wilaya', { wilaya: filters.wilaya });
    }

    return qb.getMany();
  }
}
