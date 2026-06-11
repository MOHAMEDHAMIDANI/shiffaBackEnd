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
    const [solo, clinic, enterprise] = await Promise.all([
      this.planRepo.findOne({ where: { tier: SubscriptionPlanTier.SOLO, isActive: true } }),
      this.planRepo.findOne({ where: { tier: SubscriptionPlanTier.CLINIC, isActive: true } }),
      this.planRepo.findOne({ where: { tier: SubscriptionPlanTier.ENTERPRISE, isActive: true } }),
    ]);

    if (!solo) {
      await this.seedSoloPlan();
      this.logger.log('Seeded default SOLO plan');
    }

    if (!clinic) {
      await this.seedClinicPlan();
      this.logger.log('Seeded default CLINIC plan');
    }

    if (!enterprise) {
      await this.seedEnterprisePlan();
      this.logger.log('Seeded default ENTERPRISE plan');
    }
  }

  private async seedSoloPlan(): Promise<SubscriptionPlanEntity> {
    const plan = this.planRepo.create({
      name: 'Small Clinic',
      tier: SubscriptionPlanTier.SOLO,
      maxDoctors: 1,
      maxBranches: 1, // minimum required — included, not billed separately
      features: {
        billing: true,
        catalog: true,
        appointments: true,
        queue_management: true,
        medical_records: true,
        patient_management: true,
        schedule_management: true,
        // unlocked at Clinic+
        analytics: false,
        inpatient: false,
        inventory: false,
        staff_management: false,
        doctor_management: false,
        online_consultancy: false,
      },
      yearlyPriceDZD: 119.88,
      isActive: true,
    });
    return this.planRepo.save(plan);
  }

  private async seedClinicPlan(): Promise<SubscriptionPlanEntity> {
    const plan = this.planRepo.create({
      name: 'Clinic',
      tier: SubscriptionPlanTier.CLINIC,
      maxDoctors: 10,
      maxBranches: 5,
      features: {
        billing: true,
        catalog: true,
        appointments: true,
        queue_management: true,
        medical_records: true,
        patient_management: true,
        schedule_management: true,
        analytics: true,
        inpatient: true,
        inventory: true,
        staff_management: true,
        doctor_management: true,
        online_consultancy: true,
      },
      yearlyPriceDZD: 599.88,
      isActive: true,
    });
    return this.planRepo.save(plan);
  }

  private async seedEnterprisePlan(): Promise<SubscriptionPlanEntity> {
    const plan = this.planRepo.create({
      name: 'Enterprise',
      tier: SubscriptionPlanTier.ENTERPRISE,
      maxDoctors: -1,   // -1 = unlimited
      maxBranches: -1,  // -1 = unlimited
      features: {
        billing: true,
        catalog: true,
        appointments: true,
        queue_management: true,
        medical_records: true,
        patient_management: true,
        schedule_management: true,
        analytics: true,
        inpatient: true,
        inventory: true,
        staff_management: true,
        doctor_management: true,
        online_consultancy: true,
      },
      yearlyPriceDZD: 0, // custom / negotiated offline
      isActive: true,
    });
    return this.planRepo.save(plan);
  }
}