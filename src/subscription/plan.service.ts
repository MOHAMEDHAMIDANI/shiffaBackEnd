import {
  Injectable,
  Logger,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SubscriptionPlanEntity } from './entity/subscription_plan.entity';
import { ClinicPlanOverrideEntity } from './entity/clinic_plan_override.entity';
import { CreatePlanDto } from './dto/create-plan.dto';
import { UpdatePlanDto } from './dto/update-plan.dto';
import { CreateClinicOverrideDto } from './dto/create-clinic-override.dto';
import { UpdateClinicOverrideDto } from './dto/update-clinic-override.dto';
import { SubscriptionPlanTier } from 'src/common/enum/all.enum';

/**
 * Handles plan and override CRUD only.
 * Has NO knowledge of subscriptions or clinics.
 */
@Injectable()
export class PlanService {
  private readonly logger = new Logger(PlanService.name);

  constructor(
    @InjectRepository(SubscriptionPlanEntity)
    private readonly planRepo: Repository<SubscriptionPlanEntity>,
    @InjectRepository(ClinicPlanOverrideEntity)
    private readonly overrideRepo: Repository<ClinicPlanOverrideEntity>,
  ) {}

  // ─── Plan CRUD ──────────────────────────────────────────────────────────

  async createPlan(dto: CreatePlanDto): Promise<SubscriptionPlanEntity> {
    const existing = await this.planRepo.findOne({ where: { name: dto.name } });
    if (existing) {
      throw new ConflictException(
        `A plan with the name "${dto.name}" already exists.`,
      );
    }

    const plan = this.planRepo.create({
      name: dto.name,
      tier: dto.tier,
      maxDoctors: dto.maxDoctors,
      maxBranches: dto.maxBranches,
      maxPharmacies: dto.maxPharmacies ?? 0,
      maxLaboratories: dto.maxLaboratories ?? 0,
      maxRadiologies: dto.maxRadiologies ?? 0,
      features: dto.features,
      yearlyPriceDZD: dto.yearlyPriceDZD,
      isActive: dto.isActive ?? true,
    });
    return this.planRepo.save(plan);
  }

  async updatePlan(
    id: string,
    dto: UpdatePlanDto,
  ): Promise<SubscriptionPlanEntity> {
    const plan = await this.planRepo.findOne({ where: { id } });
    if (!plan) {
      throw new NotFoundException(`Plan ${id} not found.`);
    }

    // If renaming, check uniqueness
    if (dto.name && dto.name !== plan.name) {
      const duplicate = await this.planRepo.findOne({
        where: { name: dto.name },
      });
      if (duplicate) {
        throw new ConflictException(
          `A plan with the name "${dto.name}" already exists.`,
        );
      }
    }

    Object.assign(plan, dto);
    return this.planRepo.save(plan);
  }

  /**
   * Soft-delete: deactivate the plan (sets isActive = false).
   * Called by SubscriptionLifecycleService when active subscriptions exist.
   */
  async softDeletePlan(
    id: string,
  ): Promise<{ deleted: boolean; message: string }> {
    const plan = await this.planRepo.findOne({ where: { id } });
    if (!plan) {
      throw new NotFoundException(`Plan ${id} not found.`);
    }

    plan.isActive = false;
    await this.planRepo.save(plan);
    return {
      deleted: false,
      message: 'Plan deactivated (soft-deleted).',
    };
  }

  /**
   * Hard-delete: permanently remove the plan and its overrides.
   * Called by SubscriptionLifecycleService when no active subscriptions reference it.
   */
  async hardDeletePlan(
    id: string,
  ): Promise<{ deleted: boolean; message: string }> {
    const plan = await this.planRepo.findOne({ where: { id } });
    if (!plan) {
      throw new NotFoundException(`Plan ${id} not found.`);
    }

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

  async findActivePlanByTier(
    tier: SubscriptionPlanTier,
  ): Promise<SubscriptionPlanEntity | null> {
    return this.planRepo.findOne({ where: { tier, isActive: true } });
  }

  async listActivePlans(): Promise<SubscriptionPlanEntity[]> {
    return this.planRepo.find({ where: { isActive: true } });
  }

  // ─── Clinic Plan Override CRUD ──────────────────────────────────────────

  async createClinicOverride(
    dto: CreateClinicOverrideDto,
  ): Promise<ClinicPlanOverrideEntity> {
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
      maxPharmacies: dto.maxPharmacies ?? null,
      maxLaboratories: dto.maxLaboratories ?? null,
      maxRadiologies: dto.maxRadiologies ?? null,
      features: dto.features ?? null,
      yearlyPriceDZD: dto.yearlyPriceDZD ?? null,
      notes: dto.notes ?? null,
    });
    return this.overrideRepo.save(override);
  }

  async updateClinicOverride(
    id: string,
    dto: UpdateClinicOverrideDto,
  ): Promise<ClinicPlanOverrideEntity> {
    const override = await this.overrideRepo.findOne({ where: { id } });
    if (!override) {
      throw new NotFoundException(`Clinic plan override ${id} not found.`);
    }

    if (dto.maxDoctors !== undefined) override.maxDoctors = dto.maxDoctors;
    if (dto.maxBranches !== undefined) override.maxBranches = dto.maxBranches;
    if (dto.maxPharmacies !== undefined)
      override.maxPharmacies = dto.maxPharmacies;
    if (dto.maxLaboratories !== undefined)
      override.maxLaboratories = dto.maxLaboratories;
    if (dto.maxRadiologies !== undefined)
      override.maxRadiologies = dto.maxRadiologies;
    if (dto.features !== undefined) override.features = dto.features;
    if (dto.yearlyPriceDZD !== undefined)
      override.yearlyPriceDZD = dto.yearlyPriceDZD;
    if (dto.notes !== undefined) override.notes = dto.notes;

    return this.overrideRepo.save(override);
  }

  async deleteClinicOverride(id: string): Promise<{ message: string }> {
    const override = await this.overrideRepo.findOne({ where: { id } });
    if (!override) {
      throw new NotFoundException(`Clinic plan override ${id} not found.`);
    }
    await this.overrideRepo.remove(override);
    return {
      message: 'Override removed. Clinic will now use the base plan values.',
    };
  }

  async getClinicOverrides(
    clinicId: string,
  ): Promise<ClinicPlanOverrideEntity[]> {
    return this.overrideRepo.find({
      where: { clinicId },
      relations: ['plan'],
      order: { createdAt: 'DESC' },
    });
  }

  async getOverrideById(id: string): Promise<ClinicPlanOverrideEntity> {
    const override = await this.overrideRepo.findOne({
      where: { id },
      relations: ['plan'],
    });
    if (!override) {
      throw new NotFoundException(`Clinic plan override ${id} not found.`);
    }
    return override;
  }

  /**
   * Find the override for a specific clinic + plan combination.
   * Used by SubscriptionLifecycleService.resolveEffectivePlan().
   */
  async findOverrideForClinicPlan(
    clinicId: string,
    planId: string,
  ): Promise<ClinicPlanOverrideEntity | null> {
    return this.overrideRepo.findOne({ where: { clinicId, planId } });
  }
}
