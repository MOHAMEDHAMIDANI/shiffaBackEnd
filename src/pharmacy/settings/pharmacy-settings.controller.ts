import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import {
  PharmacyAccessGuard,
  PharmacyContext,
  PharmacyCtx,
  PharmacyPermission,
} from '../common/pharmacy-access.guard';
import { PharmacySettingsService } from './pharmacy-settings.service';
import { UpdatePharmacySettingsDto } from './dto/update-pharmacy-settings.dto';

@ApiTags('Pharmacy · Settings')
@ApiBearerAuth()
@Controller('pharmacy/settings')
@UseGuards(AuthGuard, PharmacyAccessGuard)
export class PharmacySettingsController {
  constructor(private readonly service: PharmacySettingsService) {}

  /** Any pharmacy member can read settings (POS needs receipt / cash options). */
  @Get()
  @PharmacyPermission()
  get(@PharmacyCtx() ctx: PharmacyContext) {
    return this.service.get(ctx.clinicId);
  }

  /** Field-level checks (PHARMACY_PRICING / MANAGE_SETTINGS) are done in the service. */
  @Patch()
  @PharmacyPermission()
  update(
    @PharmacyCtx() ctx: PharmacyContext,
    @Body() dto: UpdatePharmacySettingsDto,
  ) {
    return this.service.update(ctx, dto);
  }
}
