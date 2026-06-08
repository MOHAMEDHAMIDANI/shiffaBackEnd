import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SubscriptionPlanEntity } from './entity/subscription_plan.entity';
import { SubscriptionPlanTier } from 'src/common/enum/all.enum';

/**
 * Seeds required subscription plans at application startup.
 * Runs once via OnApplicationBootstrap — no runtime seeding elsewhere.
 */
@Injectable()
export class SubscriptionSeeder implements OnApplicationBootstrap {
  private readonly logger = new Logger(SubscriptionSeeder.name);

  constructor(
    @InjectRepository(SubscriptionPlanEntity)
    private readonly planRepo: Repository<SubscriptionPlanEntity>,
  ) {}

  async onApplicationBootstrap() {
    const [solo, clinic] = await Promise.all([
      this.planRepo.findOne({ where: { tier: SubscriptionPlanTier.SOLO, isActive: true } }),
      this.planRepo.findOne({ where: { tier: SubscriptionPlanTier.CLINIC, isActive: true } }),
    ]);

    if (!solo) {
      await this.seedSoloPlan();
      this.logger.log('Seeded default SOLO plan');
    }

    if (!clinic) {
      await this.seedClinicPlan();
      this.logger.log('Seeded default CLINIC plan');
    }
  }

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
