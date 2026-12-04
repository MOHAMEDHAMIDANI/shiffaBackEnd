import { withDepartmentGroup } from './plan-defaults';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { OnEvent } from '@nestjs/event-emitter';
import { EntityManager, Repository, LessThan } from 'typeorm';
import { ClinicSubscriptionEntity } from './entity/clinic_subscription.entity';
import { SubscriptionPlanEntity } from './entity/subscription_plan.entity';
import { JobExecutionLogEntity } from './entity/job_execution_log.entity';
import {
  SubscriptionStatus,
  SubscriptionPlanTier,
  job_execution_status,
  FacilityType,
  FACILITY_TO_DEFAULT_PLAN_TIER,
} from 'src/common/enum/all.enum';
import { PlanService } from './plan.service';
import { ClinicContextService } from './clinic-context.service';

/**
 * Represents a subscription plan with clinic-specific overrides merged in.
 * Price fields are stripped when served to non-admin users.
 */
export interface EffectivePlan {
  id: string;
  name: string;
  tier: SubscriptionPlanTier;
  maxDoctors: number;
  maxBranches: number;
  /** Internal departments a hospital may open */
  maxPharmacies: number;
  maxLaboratories: number;
  maxRadiologies: number;
  features: Record<string, boolean>;
  yearlyPriceDZD?: number; // Only included for admins
  isActive: boolean;
  hasOverride: boolean;
  overrideId?: string;
  overrideNotes?: string;
}

/**
 * Handles subscription state transitions only.
 * Owns resolveEffectivePlan and deletePlan orchestration (which need both plan + subscription knowledge).
 */
@Injectable()
export class SubscriptionLifecycleService {
  private readonly logger = new Logger(SubscriptionLifecycleService.name);

  constructor(
    @InjectRepository(ClinicSubscriptionEntity)
    private readonly subscriptionRepo: Repository<ClinicSubscriptionEntity>,
    @InjectRepository(JobExecutionLogEntity)
    private readonly jobLogRepo: Repository<JobExecutionLogEntity>,
    private readonly planService: PlanService,
    private readonly clinicContextService: ClinicContextService,
  ) {}

  // ─── Subscription Queries ───────────────────────────────────────────────

  async getSubscription(
    clinicId: string,
  ): Promise<ClinicSubscriptionEntity | null> {
    return this.subscriptionRepo.findOne({
      where: { clinicId },
      relations: ['plan'],
    });
  }

  async isActiveForClinic(clinicId: string): Promise<boolean> {
    const sub = await this.getSubscription(clinicId);
    if (!sub) return false;
    // Business rule: after trial ends, clinic is blocked until marked paid (ACTIVE).
    return [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL].includes(
      sub.status,
    );
  }

  // ─── Clinic + Subscription Resolution ───────────────────────────────────

  /**
   * Resolves clinicId via ClinicContextService then fetches the subscription.
   * Preserves the original { clinicId, subscription } return shape.
   */
  async resolveClinicIdAndSubscription(
    providedClinicId?: string | null,
    providedBranchId?: string | null,
    providedDoctorId?: string | null,
    user?: any | null,
  ): Promise<{
    clinicId: string | null;
    subscription: ClinicSubscriptionEntity | null;
  }> {
    let clinicId = await this.clinicContextService.resolve({
      clinicId: providedClinicId,
      branchId: providedBranchId,
      doctorId: providedDoctorId,
      user,
    });

    if (!clinicId) {
      return { clinicId: null, subscription: null };
    }

    let subscription = await this.getSubscription(clinicId);

    // Resilience: If no subscription found, the provided clinicId might actually be a branchId
    if (!subscription && clinicId) {
      const resolvedClinicId =
        await this.clinicContextService.resolveFromBranch(clinicId);
      if (resolvedClinicId) {
        const resolvedSub = await this.getSubscription(resolvedClinicId);
        if (resolvedSub) {
          clinicId = resolvedClinicId;
          subscription = resolvedSub;
        }
      }
    }

    // Resilience 2: If STILL no subscription, maybe it's a child facility (internal department)
    // Child facilities inherit their parent's subscription.
    if (!subscription && clinicId) {
      const clinicData = await this.subscriptionRepo.manager.query(
        'SELECT parent_clinic_id FROM clinic WHERE id = $1',
        [clinicId],
      );
      if (clinicData?.length && clinicData[0].parent_clinic_id) {
        const parentSub = await this.getSubscription(
          clinicData[0].parent_clinic_id,
        );
        if (parentSub) {
          subscription = parentSub;
        }
      }
    }

    return { clinicId, subscription };
  }

  /** The facility that pays: the parent for a department, else the facility itself. */
  async billingRootOf(clinicId: string): Promise<string> {
    const [row] = await this.subscriptionRepo.manager.query(
      'SELECT COALESCE(parent_clinic_id, id) AS root FROM clinic WHERE id = $1',
      [clinicId],
    );
    return row?.root ?? clinicId;
  }

  // ─── Effective Plan Resolution ──────────────────────────────────────────

  /**
   * Resolves the effective plan for a clinic by merging the base plan
   * with any clinic-specific overrides.
   *
   * @param includePrice  If false, monthlyPriceUSD is omitted (for non-admin users)
   */
  async resolveEffectivePlan(
    clinicId: string,
    includePrice = false,
  ): Promise<EffectivePlan | null> {
    let subscription = await this.subscriptionRepo.findOne({
      where: { clinicId },
      relations: ['plan'],
    });
    // A department (lab / imaging / pharmacy inside a clinic) has no subscription of its own:
    // it works under its parent's plan and custom terms.
    let departmentType: string | null = null;
    if (!subscription) {
      const root = await this.billingRootOf(clinicId);
      if (root !== clinicId) {
        const [dept] = await this.subscriptionRepo.manager.query(
          'SELECT facility_type::text AS type FROM clinic WHERE id = $1',
          [clinicId],
        );
        departmentType = dept?.type ?? null;
        clinicId = root;
        subscription = await this.subscriptionRepo.findOne({ where: { clinicId }, relations: ['plan'] });
      }
    }
    if (!subscription || !subscription.plan) return null;

    const basePlan = subscription.plan;
    const override = await this.planService.findOverrideForClinicPlan(
      clinicId,
      basePlan.id,
    );

    const effective: EffectivePlan = {
      id: basePlan.id,
      name: basePlan.name,
      tier: basePlan.tier,
      maxDoctors: override?.maxDoctors ?? basePlan.maxDoctors,
      maxBranches: override?.maxBranches ?? basePlan.maxBranches,
      maxPharmacies: override?.maxPharmacies ?? basePlan.maxPharmacies,
      maxLaboratories: override?.maxLaboratories ?? basePlan.maxLaboratories,
      maxRadiologies: override?.maxRadiologies ?? basePlan.maxRadiologies,
      features: { ...basePlan.features, ...(override?.features ?? {}) },
      isActive: basePlan.isActive,
      hasOverride: !!override,
      overrideId: override?.id,
      overrideNotes: override?.notes ?? undefined,
    };

    // A department always has the pages of its own kind: when the parent's plan switches on
    // nothing of that group (e.g. a hospital on a care plan with a lab department), the
    // group comes from that kind's default plan.
    if (departmentType) {
      effective.features = withDepartmentGroup(effective.features, departmentType);
    }

    if (includePrice) {
      effective.yearlyPriceDZD =
        override?.yearlyPriceDZD != null
          ? Number(override.yearlyPriceDZD)
          : Number(basePlan.yearlyPriceDZD);
    }

    return effective;
  }

  // ─── Plan Deletion Orchestration ────────────────────────────────────────

  /**
   * Orchestrates plan deletion: checks active subscriptions, then delegates
   * to PlanService.softDeletePlan() or PlanService.hardDeletePlan().
   */
  async deletePlan(id: string): Promise<{ deleted: boolean; message: string }> {
    const activeSubscriptions = await this.subscriptionRepo.count({
      where: { planId: id },
    });

    if (activeSubscriptions > 0) {
      const result = await this.planService.softDeletePlan(id);
      return {
        deleted: result.deleted,
        message: `${result.message} ${activeSubscriptions} clinic(s) are still subscribed to it.`,
      };
    }

    return this.planService.hardDeletePlan(id);
  }

  // ─── Subscription Creation ──────────────────────────────────────────────

  private addOneMonth(from: Date): Date {
    const d = new Date(from);
    d.setUTCMonth(d.getUTCMonth() + 1);
    return d;
  }

  async createForSoloDoctor(
    clinicId: string,
  ): Promise<ClinicSubscriptionEntity> {
    const existing = await this.subscriptionRepo.findOne({
      where: { clinicId },
    });
    if (existing) return existing;

    const plan = await this.planService.findActivePlanByTier(
      SubscriptionPlanTier.SOLO,
    );
    if (!plan) {
      // This should never happen because SubscriptionSeeder seeds on bootstrap.
      // But log it if it does.
      this.logger.error(
        `No active SOLO plan found. Ensure SubscriptionSeeder is running.`,
      );
      throw new NotFoundException(
        'No active SOLO plan found. Please contact support.',
      );
    }

    const trialEndsAt = this.addOneMonth(new Date());

    const sub = this.subscriptionRepo.create({
      clinicId,
      planId: plan.id,
      status: SubscriptionStatus.TRIAL,
      startDate: new Date(),
      trialEndsAt,
      gracePeriodDays: 7,
    });
    return this.subscriptionRepo.save(sub);
  }

  async createForClinic(
    clinicId: string,
    planTier = SubscriptionPlanTier.CLINIC,
  ): Promise<ClinicSubscriptionEntity> {
    const existing = await this.subscriptionRepo.findOne({
      where: { clinicId },
    });
    if (existing) return existing;

    const plan = await this.planService.findActivePlanByTier(planTier);
    if (!plan) {
      this.logger.error(
        `No active ${planTier} plan found. Ensure SubscriptionSeeder is running.`,
      );
      throw new NotFoundException(
        `No active ${planTier} plan found. Please contact support.`,
      );
    }

    const trialEndsAt = this.addOneMonth(new Date());

    const sub = this.subscriptionRepo.create({
      clinicId,
      planId: plan.id,
      status: SubscriptionStatus.TRIAL,
      startDate: new Date(),
      trialEndsAt,
      gracePeriodDays: 7,
    });
    return this.subscriptionRepo.save(sub);
  }

  /**
   * Mark a clinic subscription as paid for one year.
   * Throws NotFoundException if no subscription exists — no silent fallback.
   */
  async markPaidForOneYear(
    clinicId: string,
  ): Promise<ClinicSubscriptionEntity> {
    return (await this.extendSubscription(clinicId, 12)).subscription;
  }

  /**
   * Where a renewal of N months starts: the current paid end date when it is
   * still in the future (early renewals keep the remaining time), else now.
   */
  renewalStartFor(sub: Pick<ClinicSubscriptionEntity, 'status' | 'endDate'>): Date {
    const now = new Date();
    if (
      sub.status === SubscriptionStatus.ACTIVE &&
      sub.endDate &&
      new Date(sub.endDate) > now
    ) {
      return new Date(sub.endDate);
    }
    return now;
  }

  /**
   * Extend a facility's paid period by `months` and make it ACTIVE.
   * Early renewals add to the current end date instead of restarting from today.
   */
  async extendSubscription(
    clinicId: string,
    months: number,
    manager?: EntityManager,
  ): Promise<{
    subscription: ClinicSubscriptionEntity;
    periodStart: Date;
    periodEnd: Date;
  }> {
    if (!Number.isInteger(months) || months < 1 || months > 60) {
      throw new BadRequestException('months must be between 1 and 60');
    }
    const repo = manager
      ? manager.getRepository(ClinicSubscriptionEntity)
      : this.subscriptionRepo;
    const sub = await repo.findOne({ where: { clinicId } });
    if (!sub) {
      throw new NotFoundException(
        `No subscription found for clinic ${clinicId}. Create a subscription first.`,
      );
    }

    const periodStart = this.renewalStartFor(sub);
    const periodEnd = new Date(periodStart);
    periodEnd.setUTCMonth(periodEnd.getUTCMonth() + months);

    sub.status = SubscriptionStatus.ACTIVE;
    sub.endDate = periodEnd;
    sub.trialEndsAt = null;
    sub.cancelledAt = null;
    const saved = await repo.save(sub);
    return { subscription: saved, periodStart, periodEnd };
  }

  /**
   * Assign a specific plan to a clinic's subscription (admin action).
   * If the clinic already has a subscription, update its plan.
   * If not, create a new subscription on TRIAL.
   */
  async assignPlanToClinic(
    clinicId: string,
    planId: string,
  ): Promise<ClinicSubscriptionEntity> {
    const plan = await this.planService.getPlanById(planId); // throws if not found

    // One subscription per facility: a department works under its facility's plan, and a plan
    // must fit the kind of facility (a lab plan for a lab, a care plan for a clinic / hospital).
    const [facility] = await this.subscriptionRepo.manager.query(
      'SELECT parent_clinic_id, facility_type::text AS type FROM clinic WHERE id = $1',
      [clinicId],
    );
    if (!facility) throw new NotFoundException('Facility not found');
    if (facility.parent_clinic_id) {
      throw new BadRequestException('A department uses the plan of its facility; change the facility plan instead');
    }
    const fits: Record<string, string[]> = {
      CLINIC: ['SOLO', 'CLINIC', 'HOSPITAL'],
      HOSPITAL: ['CLINIC', 'HOSPITAL'],
      PHARMACY: ['PHARMACY'],
      LABORATORY: ['LABORATORY'],
      RADIOLOGY: ['RADIOLOGY'],
    };
    if (facility.type && fits[facility.type] && !fits[facility.type].includes(String(plan.tier))) {
      throw new BadRequestException(`A ${facility.type} facility cannot use a ${plan.tier} plan`);
    }

    let sub = await this.subscriptionRepo.findOne({ where: { clinicId } });
    if (sub) {
      sub.planId = planId;
      return this.subscriptionRepo.save(sub);
    }

    sub = this.subscriptionRepo.create({
      clinicId,
      planId,
      status: SubscriptionStatus.TRIAL,
      startDate: new Date(),
      trialEndsAt: this.addOneMonth(new Date()),
      gracePeriodDays: 7,
    });
    return this.subscriptionRepo.save(sub);
  }

  /**
   * List active plans — delegates entirely to PlanService.
   * No runtime seeding; that's SubscriptionSeeder's job.
   */
  async listActivePlans(): Promise<SubscriptionPlanEntity[]> {
    return this.planService.listActivePlans();
  }

  // ─── Expiry Management ──────────────────────────────────────────────────

  /**
   * Bulk-update expired subscriptions using .update() instead of loading into memory.
   */
  async checkAndUpdateExpiredSubscriptions(): Promise<number> {
    const now = new Date();
    let processed = 0;

    // 1. Move ACTIVE subscriptions past endDate + gracePeriodDays to EXPIRED
    //    We do this in two steps since gracePeriodDays is per-record.
    const activeExpired = await this.subscriptionRepo.find({
      where: {
        status: SubscriptionStatus.ACTIVE,
        endDate: LessThan(now),
      },
    });

    // Partition into EXPIRED vs GRACE
    const expiredIds: string[] = [];
    const graceIds: string[] = [];

    for (const sub of activeExpired) {
      const graceEnd = new Date(sub.endDate!);
      graceEnd.setDate(graceEnd.getDate() + sub.gracePeriodDays);

      if (now > graceEnd) {
        expiredIds.push(sub.id);
      } else {
        graceIds.push(sub.id);
      }
    }

    if (expiredIds.length) {
      await this.subscriptionRepo
        .createQueryBuilder()
        .update(ClinicSubscriptionEntity)
        .set({ status: SubscriptionStatus.EXPIRED })
        .whereInIds(expiredIds)
        .execute();
      processed += expiredIds.length;
    }

    if (graceIds.length) {
      await this.subscriptionRepo
        .createQueryBuilder()
        .update(ClinicSubscriptionEntity)
        .set({ status: SubscriptionStatus.GRACE })
        .whereInIds(graceIds)
        .execute();
      processed += graceIds.length;
    }

    // 2. Bulk-update expired trial subscriptions to GRACE
    const trialResult = await this.subscriptionRepo
      .createQueryBuilder()
      .update(ClinicSubscriptionEntity)
      .set({ status: SubscriptionStatus.GRACE })
      .where('status = :status', { status: SubscriptionStatus.TRIAL })
      .andWhere('trial_ends_at < :now', { now })
      .execute();
    processed += trialResult.affected ?? 0;

    // 3. Move GRACE subscriptions to EXPIRED if their grace period is over
    const graceSubscriptions = await this.subscriptionRepo.find({
      where: { status: SubscriptionStatus.GRACE },
    });

    const graceToExpiredIds: string[] = [];
    for (const sub of graceSubscriptions) {
      let graceEnd: Date | null = null;
      if (sub.endDate) {
        graceEnd = new Date(sub.endDate);
      } else if (sub.trialEndsAt) {
        graceEnd = new Date(sub.trialEndsAt);
      }

      if (graceEnd) {
        graceEnd.setDate(graceEnd.getDate() + sub.gracePeriodDays);
        if (now > graceEnd) {
          graceToExpiredIds.push(sub.id);
        }
      }
    }

    if (graceToExpiredIds.length) {
      await this.subscriptionRepo
        .createQueryBuilder()
        .update(ClinicSubscriptionEntity)
        .set({ status: SubscriptionStatus.EXPIRED })
        .whereInIds(graceToExpiredIds)
        .execute();
      processed += graceToExpiredIds.length;
    }

    return processed;
  }

  /** Get subscriptions expiring in exactly N days */
  async getExpiringSubscriptions(
    daysAhead: number,
  ): Promise<ClinicSubscriptionEntity[]> {
    const targetStart = new Date();
    targetStart.setDate(targetStart.getDate() + daysAhead);
    targetStart.setHours(0, 0, 0, 0);

    const targetEnd = new Date(targetStart);
    targetEnd.setHours(23, 59, 59, 999);

    return this.subscriptionRepo
      .createQueryBuilder('s')
      .where('s.status IN (:...statuses)', {
        statuses: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL],
      })
      .andWhere(
        `((s.status = :active AND s.end_date BETWEEN :start AND :end)
          OR (s.status = :trial AND s.trial_ends_at BETWEEN :start AND :end))`,
        {
          active: SubscriptionStatus.ACTIVE,
          trial: SubscriptionStatus.TRIAL,
          start: targetStart,
          end: targetEnd,
        },
      )
      .getMany();
  }

  async logJobExecution(
    jobName: string,
    status: job_execution_status,
    records = 0,
    error?: string,
    meta?: any,
  ): Promise<void> {
    const log = this.jobLogRepo.create({
      jobName,
      status,
      recordsProcessed: records,
      errorMessage: error ?? null,
      metadata: meta ?? null,
    });
    await this.jobLogRepo.save(log);
  }

  // ─── Event Listeners ────────────────────────────────────────────────────

  @OnEvent('clinic.created')
  async handleClinicCreated(payload: {
    clinicId: string;
    facilityType?: FacilityType;
    isInternalDepartment?: boolean;
  }) {
    // Internal departments completely inherit their parent's subscription
    if (payload.isInternalDepartment) {
      this.logger.log(
        `Skipping subscription creation for internal department ${payload.clinicId} - inheriting from parent`,
      );
      return;
    }

    const facilityType = payload.facilityType ?? FacilityType.CLINIC;
    const planTier =
      FACILITY_TO_DEFAULT_PLAN_TIER[facilityType] ?? SubscriptionPlanTier.SOLO;

    if (planTier === SubscriptionPlanTier.SOLO) {
      await this.createForSoloDoctor(payload.clinicId);
    } else {
      await this.createForClinic(payload.clinicId, planTier);
    }

    this.logger.log(
      `Created default ${planTier} subscription for new ${facilityType} facility ${payload.clinicId}`,
    );
  }

  @OnEvent('clinic.upgraded')
  async handleClinicUpgraded(payload: { clinicId: string }) {
    const { clinicId } = payload;
    const sub = await this.subscriptionRepo.findOne({ where: { clinicId } });
    if (!sub) {
      await this.createForClinic(clinicId, SubscriptionPlanTier.CLINIC);
      this.logger.log(
        `Created FULL CLINIC subscription for upgraded clinic ${clinicId}`,
      );
      return;
    }

    const plan = await this.planService.findActivePlanByTier(
      SubscriptionPlanTier.CLINIC,
    );
    if (!plan) {
      this.logger.error(
        'No active CLINIC plan found during upgrade. Ensure SubscriptionSeeder is running.',
      );
      return;
    }

    sub.planId = plan.id;
    await this.subscriptionRepo.save(sub);
    this.logger.log(
      `Upgraded existing subscription for clinic ${clinicId} to FULL CLINIC tier`,
    );
  }
}
