import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from 'src/auth/auth.guard';
import { staff_permission as P } from 'src/common/enum/all.enum';
import { PharmacyAccessGuard, PharmacyContext, PharmacyCtx, PharmacyPermission } from '../common/pharmacy-access.guard';
import { PharmacyRxRequestsService } from './pharmacy-rx-requests.service';
import { AcceptRxRequestDto, PickupCodeDto, RejectRxRequestDto, RxRequestListQueryDto, RxRequestStatusDto } from './dto/rx-journey.dto';

/** Prescriptions sent by patients to this pharmacy (plan step 08 §4). */
@ApiTags('Pharmacy · Patient requests')
@ApiBearerAuth()
@Controller('pharmacy/rx-requests')
@UseGuards(AuthGuard, PharmacyAccessGuard)
@PharmacyPermission(P.DISPENSE_MEDICATION)
export class PharmacyRxRequestsController {
  constructor(private readonly service: PharmacyRxRequestsService) {}

  @Get()
  list(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RxRequestListQueryDto) {
    return this.service.list(ctx, q);
  }

  /** Pickup: the patient shows the 6-digit code at the counter. */
  @Post('by-pickup-code')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  byPickupCode(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: PickupCodeDto) {
    return this.service.byPickupCode(ctx, dto.code);
  }

  @Get(':id')
  get(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(ctx, id);
  }

  @Post(':id/accept')
  accept(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AcceptRxRequestDto) {
    return this.service.accept(ctx, id, dto);
  }

  @Post(':id/reject')
  reject(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectRxRequestDto) {
    return this.service.reject(ctx, id, dto);
  }

  @Post(':id/status')
  setStatus(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RxRequestStatusDto) {
    return this.service.setStatus(ctx, id, dto);
  }
}
