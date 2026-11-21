import { PLAN_TIER_DEFAULTS } from './plan-defaults';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SubscriptionPlanEntity } from './entity/subscription_plan.entity';
import { SubscriptionPlanTier } from 'src/common/enum/all.enum';

@Injectable()
export class SubscriptionSeeder implements OnApplicationBootstrap {
  private readonly logger = new Logger(SubscriptionSeeder.name);

  constructor(
    @InjectRepository(SubscriptionPlanEntity)
    private readonly planRepo: Repository<SubscriptionPlanEntity>,
  ) {}

  async onApplicationBootstrap() {
    const [solo, clinic, hospital, pharmacy, laboratory, radiology] =
      await Promise.all([
        this.planRepo.findOne({
          where: { tier: SubscriptionPlanTier.SOLO, isActive: true },
        }),
        this.planRepo.findOne({
          where: { tier: SubscriptionPlanTier.CLINIC, isActive: true },
        }),
        this.planRepo.findOne({
          where: { tier: SubscriptionPlanTier.HOSPITAL, isActive: true },
        }),
        this.planRepo.findOne({
          where: { tier: SubscriptionPlanTier.PHARMACY, isActive: true },
        }),
        this.planRepo.findOne({
          where: { tier: SubscriptionPlanTier.LABORATORY, isActive: true },
        }),
        this.planRepo.findOne({
          where: { tier: SubscriptionPlanTier.RADIOLOGY, isActive: true },
        }),
      ]);

    if (!solo) {
      await this.seedSoloPlan();
      this.logger.warn('Seeded default SOLO plan');
    }
    if (!clinic) {
      await this.seedClinicPlan();
      this.logger.log('Seeded default CLINIC plan');
    }
    if (!hospital) {
      await this.seedHospitalPlan();
      this.logger.log('Seeded default HOSPITAL plan');
    }
    if (!pharmacy) {
      await this.seedPharmacyPlan();
      this.logger.log('Seeded default PHARMACY plan');
    }
    if (!laboratory) {
      await this.seedLaboratoryPlan();
      this.logger.log('Seeded default LABORATORY plan');
    }
    if (!radiology) {
      await this.seedRadiologyPlan();
      this.logger.log('Seeded default RADIOLOGY plan');
    }
  }

  private async seedSoloPlan(): Promise<SubscriptionPlanEntity> {
    const plan = this.planRepo.create({
      name: 'Small Clinic',
      tier: SubscriptionPlanTier.SOLO,
      ...PLAN_TIER_DEFAULTS[SubscriptionPlanTier.SOLO],
      yearlyPriceDZD: 119.88,
      isActive: true,
    });
    return this.planRepo.save(plan);
  }

  private async seedClinicPlan(): Promise<SubscriptionPlanEntity> {
    const plan = this.planRepo.create({
      name: 'Clinic',
      tier: SubscriptionPlanTier.CLINIC,
      ...PLAN_TIER_DEFAULTS[SubscriptionPlanTier.CLINIC],
      yearlyPriceDZD: 599.88,
      isActive: true,
    });
    return this.planRepo.save(plan);
  }

  private async seedHospitalPlan(): Promise<SubscriptionPlanEntity> {
    const plan = this.planRepo.create({
      name: 'Hospital',
      tier: SubscriptionPlanTier.HOSPITAL,
      ...PLAN_TIER_DEFAULTS[SubscriptionPlanTier.HOSPITAL],
      yearlyPriceDZD: 0,
      isActive: true,
    });
    return this.planRepo.save(plan);
  }

  /**
   * Pharmacy plan: focuses on dispensing, stock management, billing.
   * No doctor/appointment features.
   */
  private async seedPharmacyPlan(): Promise<SubscriptionPlanEntity> {
    const plan = this.planRepo.create({
      name: 'Pharmacy',
      tier: SubscriptionPlanTier.PHARMACY,
      ...PLAN_TIER_DEFAULTS[SubscriptionPlanTier.PHARMACY],
      yearlyPriceDZD: 179.88,
      isActive: true,
    });
    return this.planRepo.save(plan);
  }

  /**
   * Laboratory plan: focuses on lab orders and results management.
   * No doctor/appointment features.
   */
  private async seedLaboratoryPlan(): Promise<SubscriptionPlanEntity> {
    const plan = this.planRepo.create({
      name: 'Laboratory',
      tier: SubscriptionPlanTier.LABORATORY,
      ...PLAN_TIER_DEFAULTS[SubscriptionPlanTier.LABORATORY],
      yearlyPriceDZD: 239.88,
      isActive: true,
    });
    return this.planRepo.save(plan);
  }

  /**
   * Radiology plan: imaging requests, department queue, reporting.
   * Radiologists are doctors (they sign reports), so the plan allows doctors,
   * medical records (patients / reports) and the department queue.
   * Doctor appointments stay off: exam booking is the radiology booking module.
   */
  private async seedRadiologyPlan(): Promise<SubscriptionPlanEntity> {
    const plan = this.planRepo.create({
      name: 'Radiology Center',
      tier: SubscriptionPlanTier.RADIOLOGY,
      ...PLAN_TIER_DEFAULTS[SubscriptionPlanTier.RADIOLOGY],
      yearlyPriceDZD: 299.88,
      isActive: true,
    });
    return this.planRepo.save(plan);
  }
}
