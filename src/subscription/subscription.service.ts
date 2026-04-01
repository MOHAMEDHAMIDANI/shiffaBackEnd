import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { OnEvent } from '@nestjs/event-emitter';
import { Repository, LessThan, DataSource } from 'typeorm';
import { ClinicSubscriptionEntity } from './entity/clinic_subscription.entity';
import { SubscriptionPlanEntity } from './entity/subscription_plan.entity';
import { JobExecutionLogEntity } from './entity/job_execution_log.entity';
import { SubscriptionStatus, SubscriptionPlanTier, job_execution_status } from 'src/common/enum/all.enum';

@Injectable()
export class SubscriptionService {
  private readonly logger = new Logger(SubscriptionService.name);

  constructor(
    @InjectRepository(ClinicSubscriptionEntity)
    private readonly subscriptionRepo: Repository<ClinicSubscriptionEntity>,
    @InjectRepository(SubscriptionPlanEntity)
    private readonly planRepo: Repository<SubscriptionPlanEntity>,
    @InjectRepository(JobExecutionLogEntity)
    private readonly jobLogRepo: Repository<JobExecutionLogEntity>,
    private readonly dataSource: DataSource,
  ) {}

  async getSubscription(clinicId: string): Promise<ClinicSubscriptionEntity | null> {
    return this.subscriptionRepo.findOne({
      where: { clinicId },
      relations: ['plan'],
    });
  }

  async resolveClinicIdAndSubscription(
    providedClinicId?: string | null,
    providedBranchId?: string | null,
  ): Promise<{ clinicId: string | null; subscription: ClinicSubscriptionEntity | null; }> {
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

    if (!clinicId) {
      return { clinicId: null, subscription: null };
    }

    const subscription = await this.getSubscription(clinicId);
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
      features: { billing: true, visit: true, inpatient: false, analytics: false },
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
      features: { billing: true, visit: true, inpatient: true, analytics: true },
      monthlyPriceUSD: 49.99,
      isActive: true,
    });
    return this.planRepo.save(plan);
  }
}
