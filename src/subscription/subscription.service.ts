import { Injectable, Logger, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { OnEvent } from '@nestjs/event-emitter';
import { Repository, LessThan, DataSource } from 'typeorm';
import { ClinicSubscriptionEntity } from './entity/clinic_subscription.entity';
import { SubscriptionPlanEntity } from './entity/subscription_plan.entity';
import { ClinicPlanOverrideEntity } from './entity/clinic_plan_override.entity';
import { JobExecutionLogEntity } from './entity/job_execution_log.entity';
import { SubscriptionStatus, SubscriptionPlanTier, job_execution_status, role_type } from 'src/common/enum/all.enum';
import { CreatePlanDto } from './dto/create-plan.dto';
import { UpdatePlanDto } from './dto/update-plan.dto';
import { CreateClinicOverrideDto } from './dto/create-clinic-override.dto';
import { UpdateClinicOverrideDto } from './dto/update-clinic-override.dto';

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
  features: Record<string, boolean>;
  monthlyPriceUSD?: number; // Only included for admins
  isActive: boolean;
  hasOverride: boolean;
  overrideId?: string;
  overrideNotes?: string;
}

@Injectable()
export class SubscriptionService {
  private readonly logger = new Logger(SubscriptionService.name);

  constructor(
    @InjectRepository(ClinicSubscriptionEntity)
    private readonly subscriptionRepo: Repository<ClinicSubscriptionEntity>,
    @InjectRepository(SubscriptionPlanEntity)
    private readonly planRepo: Repository<SubscriptionPlanEntity>,
    @InjectRepository(ClinicPlanOverrideEntity)
    private readonly overrideRepo: Repository<ClinicPlanOverrideEntity>,
    @InjectRepository(JobExecutionLogEntity)
    private readonly jobLogRepo: Repository<JobExecutionLogEntity>,
    private readonly dataSource: DataSource,
  ) {}

  // ─── Plan CRUD ──────────────────────────────────────────────────────────

  async createPlan(dto: CreatePlanDto): Promise<SubscriptionPlanEntity> {
    const existing = await this.planRepo.findOne({ where: { name: dto.name } });
    if (existing) {
      throw new ConflictException(`A plan with the name "${dto.name}" already exists.`);
    }

    const plan = this.planRepo.create({
      name: dto.name,
      tier: dto.tier,
      maxDoctors: dto.maxDoctors,
      maxBranches: dto.maxBranches,
      features: dto.features,
      monthlyPriceUSD: dto.monthlyPriceUSD,
      isActive: dto.isActive ?? true,
    });
    return this.planRepo.save(plan);
  }

  async updatePlan(id: string, dto: UpdatePlanDto): Promise<SubscriptionPlanEntity> {
    const plan = await this.planRepo.findOne({ where: { id } });
    if (!plan) {
      throw new NotFoundException(`Plan ${id} not found.`);
    }

    // If renaming, check uniqueness
    if (dto.name && dto.name !== plan.name) {
      const duplicate = await this.planRepo.findOne({ where: { name: dto.name } });
      if (duplicate) {
        throw new ConflictException(`A plan with the name "${dto.name}" already exists.`);
      }
    }

    Object.assign(plan, dto);
    return this.planRepo.save(plan);
  }

  async deletePlan(id: string): Promise<{ deleted: boolean; message: string }> {
    const plan = await this.planRepo.findOne({ where: { id } });
    if (!plan) {
      throw new NotFoundException(`Plan ${id} not found.`);
    }

    // Check if any clinics are currently subscribed to this plan
    const activeSubscriptions = await this.subscriptionRepo.count({
      where: { planId: id },
    });
    if (activeSubscriptions > 0) {
      // Soft-delete: just deactivate
      plan.isActive = false;
      await this.planRepo.save(plan);
      return {
        deleted: false,
        message: `Plan deactivated (soft-deleted). ${activeSubscriptions} clinic(s) are still subscribed to it.`,
      };
    }

    // Hard-delete if no subscriptions reference it
    await this.overrideRepo.delete({ planId: id });
    await this.planRepo.remove(plan);
    return { deleted: true, message: 'Plan permanently deleted.' };
  }

  async getPlanById(id: string): Promise<SubscriptionPlanEntity> {
    const plan = await this.planRepo.findOne({ where: { id } });
    if (!plan) {
      throw new NotFoundException(`Plan ${id} not found.`);
    }
    return plan;
  }

  async listAllPlans(): Promise<SubscriptionPlanEntity[]> {
    return this.planRepo.find({ order: { tier: 'ASC', createdAt: 'ASC' } });
  }

  // ─── Clinic Plan Override CRUD ──────────────────────────────────────────

  async createClinicOverride(dto: CreateClinicOverrideDto): Promise<ClinicPlanOverrideEntity> {
    // Verify plan exists
    const plan = await this.planRepo.findOne({ where: { id: dto.planId } });
    if (!plan) {
      throw new NotFoundException(`Plan ${dto.planId} not found.`);
    }

    // Check for existing override
    const existing = await this.overrideRepo.findOne({
      where: { clinicId: dto.clinicId, planId: dto.planId },
    });
    if (existing) {
      throw new ConflictException(
        `An override already exists for clinic ${dto.clinicId} on plan ${dto.planId}. Use PATCH to update it.`,
      );
    }

    const override = this.overrideRepo.create({
      clinicId: dto.clinicId,
      planId: dto.planId,
      maxDoctors: dto.maxDoctors ?? null,
      maxBranches: dto.maxBranches ?? null,
      features: dto.features ?? null,
      monthlyPriceUSD: dto.monthlyPriceUSD ?? null,
      notes: dto.notes ?? null,
    });
    return this.overrideRepo.save(override);
  }

  async updateClinicOverride(id: string, dto: UpdateClinicOverrideDto): Promise<ClinicPlanOverrideEntity> {
    const override = await this.overrideRepo.findOne({ where: { id } });
    if (!override) {
      throw new NotFoundException(`Clinic plan override ${id} not found.`);
    }

    if (dto.maxDoctors !== undefined) override.maxDoctors = dto.maxDoctors;
    if (dto.maxBranches !== undefined) override.maxBranches = dto.maxBranches;
    if (dto.features !== undefined) override.features = dto.features;
    if (dto.monthlyPriceUSD !== undefined) override.monthlyPriceUSD = dto.monthlyPriceUSD;
    if (dto.notes !== undefined) override.notes = dto.notes;

    return this.overrideRepo.save(override);
  }

  async deleteClinicOverride(id: string): Promise<{ message: string }> {
    const override = await this.overrideRepo.findOne({ where: { id } });
    if (!override) {
      throw new NotFoundException(`Clinic plan override ${id} not found.`);
    }
    await this.overrideRepo.remove(override);
    return { message: 'Override removed. Clinic will now use the base plan values.' };
  }

  async getClinicOverrides(clinicId: string): Promise<ClinicPlanOverrideEntity[]> {
    return this.overrideRepo.find({
      where: { clinicId },
      relations: ['plan'],
      order: { createdAt: 'DESC' },
    });
  }

  async getOverrideById(id: string): Promise<ClinicPlanOverrideEntity> {
    const override = await this.overrideRepo.findOne({ where: { id }, relations: ['plan'] });
    if (!override) {
      throw new NotFoundException(`Clinic plan override ${id} not found.`);
    }
    return override;
  }

  // ─── Effective Plan Resolution ──────────────────────────────────────────

  /**
   * Resolves the effective plan for a clinic by merging the base plan
   * with any clinic-specific overrides.
   *
   * @param includePrice  If false, monthlyPriceUSD is omitted (for non-admin users)
   */
  async resolveEffectivePlan(clinicId: string, includePrice = false): Promise<EffectivePlan | null> {
    const subscription = await this.subscriptionRepo.findOne({
      where: { clinicId },
      relations: ['plan'],
    });
    if (!subscription || !subscription.plan) return null;

    const basePlan = subscription.plan;
    const override = await this.overrideRepo.findOne({
      where: { clinicId, planId: basePlan.id },
    });

    const effective: EffectivePlan = {
      id: basePlan.id,
      name: basePlan.name,
      tier: basePlan.tier,
      maxDoctors: override?.maxDoctors ?? basePlan.maxDoctors,
      maxBranches: override?.maxBranches ?? basePlan.maxBranches,
      features: { ...basePlan.features, ...(override?.features ?? {}) },
      isActive: basePlan.isActive,
      hasOverride: !!override,
      overrideId: override?.id,
      overrideNotes: override?.notes ?? undefined,
    };

    if (includePrice) {
      effective.monthlyPriceUSD = override?.monthlyPriceUSD != null
        ? Number(override.monthlyPriceUSD)
        : Number(basePlan.monthlyPriceUSD);
    }

    return effective;
  }

  // ─── Existing Methods (preserved) ───────────────────────────────────────

  async getSubscription(clinicId: string): Promise<ClinicSubscriptionEntity | null> {
    return this.subscriptionRepo.findOne({
      where: { clinicId },
      relations: ['plan'],
    });
  }

  async resolveClinicIdAndSubscription(
    providedClinicId?: string | null,
    providedBranchId?: string | null,
    providedDoctorId?: string | null,
    user?: any | null,
  ): Promise<{ clinicId: string | null; subscription: ClinicSubscriptionEntity | null; }> {
    this.logger.debug(`[subscription] Resolving clinic for clinicId=${providedClinicId}, branchId=${providedBranchId}, doctorId=${providedDoctorId}`);
    let clinicId = providedClinicId;
    if (!clinicId && providedBranchId) {
      try {
        const result = await this.dataSource.query(
          'SELECT "clinic_id" FROM "clinic_branch" WHERE "id" = $1 LIMIT 1',
          [providedBranchId],
        );
        if (result && result.length > 0) {
          clinicId = result[0].clinic_id;
        }
      } catch (error) {
        this.logger.warn(`Could not resolve branchId ${providedBranchId} to a clinic: ${error.message}`);
      }
    }

    // NEW: Resolve clinicId from a provided doctorId
    if (!clinicId && providedDoctorId) {
      try {
        // Try primary branch first
        let result = await this.dataSource.query(
          'SELECT cb.clinic_id FROM doctor d JOIN clinic_branch cb ON cb.id = d.primary_branch_id WHERE d.id = $1 LIMIT 1',
          [providedDoctorId]
        );
        
        // If not found, try any associated branch
        if (!result || result.length === 0) {
          result = await this.dataSource.query(
            'SELECT cb.clinic_id FROM doctor_branch_associations dba JOIN clinic_branch cb ON cb.id = dba.branch_id WHERE dba.doctor_id = $1 LIMIT 1',
            [providedDoctorId]
          );
        }
        
        if (result && result.length > 0) {
          clinicId = result[0].clinic_id;
        }
      } catch (error) {
        this.logger.warn(`Could not resolve doctorId ${providedDoctorId} to a clinic: ${error.message}`);
      }
    }

    // NEW: Resolve clinicId from the user context if missing (e.g., for analytics endpoints)
    if (!clinicId && user && (user.sub || user.id) && user.role) {
      const userId = user.sub || user.id;
      try {
        if (user.role === role_type.CLINIC_OWNER) {
          const result = await this.dataSource.query(
            'SELECT c.id FROM clinic c JOIN clinic_owner co ON c.owner_id = co.id WHERE co.user_id = $1 LIMIT 1',
            [userId]
          );
          if (result && result.length > 0) clinicId = result[0].id;
        } else {
          // 1. Check clinic_staff (Standard mapping for most employees)
          let result = await this.dataSource.query(
            'SELECT clinic_id FROM clinic_staff WHERE user_id = $1 LIMIT 1',
            [userId]
          );
          
          // 2. Check clinic_member (Fallback / legacy mapping)
          if (!result || result.length === 0) {
             result = await this.dataSource.query(
              'SELECT clinic_id FROM clinic_member WHERE user_id = $1 LIMIT 1',
              [userId]
            );
          }

          // 3. DOCTOR-specific alternative mappings
          if ((!result || result.length === 0) && user.role === role_type.DOCTOR) {
            this.logger.debug(`[subscription] User ${userId} is DOCTOR, trying branch mappings...`);
            // Try primary branch
            result = await this.dataSource.query(
              'SELECT cb.clinic_id FROM doctor d JOIN clinic_branch cb ON cb.id = d.primary_branch_id WHERE d.user_id = $1 LIMIT 1',
              [userId]
            );
            
            // Try associations
            if (!result || result.length === 0) {
              result = await this.dataSource.query(
                'SELECT cb.clinic_id FROM doctor_branch_associations dba JOIN clinic_branch cb ON cb.id = dba.branch_id JOIN doctor d ON d.id = dba.doctor_id WHERE d.user_id = $1 LIMIT 1',
                [userId]
              );
            }
          }

          if (result && result.length > 0) {
            clinicId = result[0].clinic_id;
            this.logger.debug(`[subscription] Resolved clinicId ${clinicId} for user ${userId}`);
          } else {
            this.logger.warn(`[subscription] Failed to resolve clinicId for user ${userId} (Role: ${user.role})`);
          }
        }
      } catch (error) {
        this.logger.warn(`Could not resolve user ${userId} to a clinic: ${error.message}`);
      }
    }

    if (!clinicId) {
      return { clinicId: null, subscription: null };
    }

    let subscription = await this.getSubscription(clinicId);

    // Resilience: If no subscription found, the provided clinicId might actually be a branchId
    if (!subscription && clinicId) {
      try {
        const branchResult = await this.dataSource.query(
          'SELECT "clinic_id" FROM "clinic_branch" WHERE "id" = $1 LIMIT 1',
          [clinicId],
        );
        if (branchResult && branchResult.length > 0) {
          const resolvedClinicId = branchResult[0].clinic_id;
          const resolvedSub = await this.getSubscription(resolvedClinicId);
          if (resolvedSub) {
            clinicId = resolvedClinicId;
            subscription = resolvedSub;
          }
        }
      } catch (error) {
        this.logger.warn(`Secondary branch-to-clinic resolution failed for ${clinicId}: ${error.message}`);
      }
    }

    return { clinicId, subscription };
  }

  async isActiveForClinic(clinicId: string): Promise<boolean> {
    const sub = await this.getSubscription(clinicId);
    if (!sub) return false;
    // Business rule: after trial ends, clinic is blocked until marked paid (ACTIVE).
    return [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL].includes(sub.status);
  }

  private addOneMonth(from: Date): Date {
    const d = new Date(from);
    d.setMonth(d.getMonth() + 1);
    return d;
  }

  private addOneYear(from: Date): Date {
    const d = new Date(from);
    d.setFullYear(d.getFullYear() + 1);
    return d;
  }

  async createForSoloDoctor(clinicId: string): Promise<ClinicSubscriptionEntity> {
    const existing = await this.subscriptionRepo.findOne({ where: { clinicId } });
    if (existing) return existing;

    let plan = await this.planRepo.findOne({
      where: { tier: SubscriptionPlanTier.SOLO, isActive: true },
    });
    if (!plan) {
      plan = await this.seedSoloPlan();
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

  async createForClinic(clinicId: string, planTier = SubscriptionPlanTier.CLINIC): Promise<ClinicSubscriptionEntity> {
    const existing = await this.subscriptionRepo.findOne({ where: { clinicId } });
    if (existing) return existing;

    let plan = await this.planRepo.findOne({ where: { tier: planTier, isActive: true } });
    if (!plan) plan = await this.seedClinicPlan();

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

  async markPaidForOneYear(clinicId: string): Promise<ClinicSubscriptionEntity> {
    const sub = await this.subscriptionRepo.findOne({ where: { clinicId } });
    if (!sub) {
      // If subscription wasn't created for some reason, create it first.
      const created = await this.createForSoloDoctor(clinicId);
      created.status = SubscriptionStatus.ACTIVE;
      created.endDate = this.addOneYear(new Date());
      created.cancelledAt = null as any;
      return this.subscriptionRepo.save(created);
    }

    sub.status = SubscriptionStatus.ACTIVE;
    sub.endDate = this.addOneYear(new Date());
    sub.cancelledAt = null as any;
    return this.subscriptionRepo.save(sub);
  }

  /**
   * Assign a specific plan to a clinic's subscription (admin action).
   * If the clinic already has a subscription, update its plan.
   * If not, create a new subscription on TRIAL.
   */
  async assignPlanToClinic(clinicId: string, planId: string): Promise<ClinicSubscriptionEntity> {
    const plan = await this.planRepo.findOne({ where: { id: planId } });
    if (!plan) throw new NotFoundException(`Plan ${planId} not found.`);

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

  async listActivePlans(): Promise<SubscriptionPlanEntity[]> {
    // Ensure at least SOLO and CLINIC exist
    const [solo, clinic] = await Promise.all([
      this.planRepo.findOne({ where: { tier: SubscriptionPlanTier.SOLO, isActive: true } }),
      this.planRepo.findOne({ where: { tier: SubscriptionPlanTier.CLINIC, isActive: true } }),
    ]);
    if (!solo) await this.seedSoloPlan();
    if (!clinic) await this.seedClinicPlan();
    return this.planRepo.find({ where: { isActive: true } });
  }

  async checkAndUpdateExpiredSubscriptions(): Promise<number> {
    const now = new Date();
    const activeExpired = await this.subscriptionRepo.find({
      where: {
        status: SubscriptionStatus.ACTIVE,
        endDate: LessThan(now),
      },
    });

    let processed = 0;
    for (const sub of activeExpired) {
      const graceEnd = new Date(sub.endDate!);
      graceEnd.setDate(graceEnd.getDate() + sub.gracePeriodDays);

      if (now > graceEnd) {
        sub.status = SubscriptionStatus.EXPIRED;
      } else {
        sub.status = SubscriptionStatus.GRACE;
      }
      await this.subscriptionRepo.save(sub);
      processed++;
    }

    // Also expire trial subscriptions past trial end
    const expiredTrials = await this.subscriptionRepo.find({
      where: {
        status: SubscriptionStatus.TRIAL,
        trialEndsAt: LessThan(now),
      },
    });
    for (const sub of expiredTrials) {
      sub.status = SubscriptionStatus.GRACE;
      await this.subscriptionRepo.save(sub);
      processed++;
    }

    return processed;
  }

  async logJobExecution(jobName: string, status: job_execution_status, records = 0, error?: string, meta?: any): Promise<void> {
    const log = this.jobLogRepo.create({
      jobName,
      status,
      recordsProcessed: records,
      errorMessage: error ?? null,
      metadata: meta ?? null,
    });
    await this.jobLogRepo.save(log);
  }

  /** Get subscriptions expiring in exactly N days */
  async getExpiringSubscriptions(daysAhead: number): Promise<ClinicSubscriptionEntity[]> {
    const targetStart = new Date();
    targetStart.setDate(targetStart.getDate() + daysAhead);
    targetStart.setHours(0, 0, 0, 0);

    const targetEnd = new Date(targetStart);
    targetEnd.setHours(23, 59, 59, 999);

    return this.subscriptionRepo
      .createQueryBuilder('s')
      .where('s.status IN (:...statuses)', { statuses: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIAL] })
      .andWhere('s.endDate BETWEEN :start AND :end', { start: targetStart, end: targetEnd })
      .getMany();
  }

  // ─── Event Listeners ────────────────────────────────────────────────────

  @OnEvent('clinic.created')
  async handleClinicCreated(payload: { clinicId: string }) {
    await this.createForSoloDoctor(payload.clinicId);
    this.logger.log(`Created default SOLO subscription for new clinic ${payload.clinicId}`);
  }

  @OnEvent('clinic.upgraded')
  async handleClinicUpgraded(payload: { clinicId: string }) {
    const { clinicId } = payload;
    const sub = await this.subscriptionRepo.findOne({ where: { clinicId } });
    if (!sub) {
      await this.createForClinic(clinicId, SubscriptionPlanTier.CLINIC);
      this.logger.log(`Created FULL CLINIC subscription for upgraded clinic ${clinicId}`);
      return;
    }

    let plan = await this.planRepo.findOne({ where: { tier: SubscriptionPlanTier.CLINIC, isActive: true } });
    if (!plan) plan = await this.seedClinicPlan();

    sub.planId = plan.id;
    await this.subscriptionRepo.save(sub);
    this.logger.log(`Upgraded existing subscription for clinic ${clinicId} to FULL CLINIC tier`);
  }

  // ─── Private seed helpers ─────────────────────────────────────────────────

  private async seedSoloPlan(): Promise<SubscriptionPlanEntity> {
    const plan = this.planRepo.create({
      name: 'Solo Doctor',
      tier: SubscriptionPlanTier.SOLO,
      maxDoctors: 1,
      maxBranches: 0,
      features: {
        billing: true,
        visit: true,
        inpatient: false,
        analytics: false,
        patient_management: true,
        appointments: true,
        queue_management: true,
        medical_records: true,
        doctor_management: false,
        schedule_management: true,
        staff_management: false,
        inventory: false,
        catalog: true,
        online_consultancy: false,
      },
      monthlyPriceUSD: 9.99,
      isActive: true,
    });
    return this.planRepo.save(plan);
  }

  private async seedClinicPlan(): Promise<SubscriptionPlanEntity> {
    const plan = this.planRepo.create({
      name: 'Clinic',
      tier: SubscriptionPlanTier.CLINIC,
      maxDoctors: 10,
      maxBranches: 3,
      features: {
        billing: true,
        visit: true,
        inpatient: true,
        analytics: true,
        patient_management: true,
        appointments: true,
        queue_management: true,
        medical_records: true,
        doctor_management: true,
        schedule_management: true,
        staff_management: true,
        inventory: true,
        catalog: true,
        online_consultancy: true,
      },
      monthlyPriceUSD: 49.99,
      isActive: true,
    });
    return this.planRepo.save(plan);
  }
}
