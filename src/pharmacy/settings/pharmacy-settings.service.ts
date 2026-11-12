import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { staff_permission } from 'src/common/enum/all.enum';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { PharmacySettingsEntity } from './pharmacy-settings.entity';
import {
  PRICING_FIELDS,
  UpdatePharmacySettingsDto,
} from './dto/update-pharmacy-settings.dto';

@Injectable()
export class PharmacySettingsService {
  constructor(
    @InjectRepository(PharmacySettingsEntity)
    private readonly repo: Repository<PharmacySettingsEntity>,
  ) {}

  /** Returns the pharmacy's settings, creating the default row on first access. */
  async get(clinicId: string): Promise<PharmacySettingsEntity> {
    const existing = await this.repo.findOne({ where: { clinicId } });
    if (existing) return existing;
    await this.repo
      .createQueryBuilder()
      .insert()
      .values({ clinicId })
      .orIgnore()
      .execute();
    return this.repo.findOneOrFail({ where: { clinicId } });
  }

  async update(
    ctx: PharmacyContext,
    dto: UpdatePharmacySettingsDto,
  ): Promise<PharmacySettingsEntity> {
    if (!ctx.isOwner) {
      const changed = Object.keys(dto).filter(
        (k) => (dto as Record<string, unknown>)[k] !== undefined,
      );
      const pricing = new Set<string>(PRICING_FIELDS);
      if (
        changed.some((k) => pricing.has(k)) &&
        !ctx.permissions.has(staff_permission.PHARMACY_PRICING)
      ) {
        throw new ForbiddenException('Changing prices requires PHARMACY_PRICING');
      }
      if (
        changed.some((k) => !pricing.has(k)) &&
        !ctx.permissions.has(staff_permission.MANAGE_SETTINGS)
      ) {
        throw new ForbiddenException('Changing settings requires MANAGE_SETTINGS');
      }
    }

    const settings = await this.get(ctx.clinicId);
    Object.assign(settings, dto, { updatedById: ctx.userId });
    return this.repo.save(settings);
  }
}
