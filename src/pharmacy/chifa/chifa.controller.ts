import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { staff_permission as P } from 'src/common/enum/all.enum';
import { PharmacyAccessGuard, PharmacyContext, PharmacyCtx, PharmacyPermission } from '../common/pharmacy-access.guard';
import { ChifaService } from './chifa.service';
import {
  ClaimPaymentDto,
  ClaimQueryDto,
  CreateClaimDto,
  ExportFormatDto,
  InsuranceDto,
  InsuranceQueryDto,
  RejectedQueryDto,
  UnclaimedQueryDto,
  UpdateInsuranceDto,
  WriteOffDto,
} from './dto/chifa.dto';

/** Chifa / CNAS tiers payant (plan step 12). */
@ApiTags('Pharmacy · Chifa')
@ApiBearerAuth()
@Controller('pharmacy/chifa')
@UseGuards(AuthGuard, PharmacyAccessGuard)
@PharmacyPermission(P.PHARMACY_CHIFA)
export class ChifaController {
  constructor(private readonly service: ChifaService) {}

  @Get('organisms')
  @PharmacyPermission(P.PHARMACY_CHIFA, P.PHARMACY_POS, P.DISPENSE_MEDICATION)
  organisms() {
    return this.service.organisms();
  }

  /** Search is also needed at the counter (POS / dispensing). */
  @Get('insurances')
  @PharmacyPermission(P.PHARMACY_CHIFA, P.PHARMACY_POS, P.DISPENSE_MEDICATION)
  insurances(@PharmacyCtx() ctx: PharmacyContext, @Query() q: InsuranceQueryDto) {
    return this.service.insurances(ctx, q);
  }

  @Post('insurances')
  @PharmacyPermission(P.PHARMACY_CHIFA, P.PHARMACY_POS, P.DISPENSE_MEDICATION)
  createInsurance(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: InsuranceDto) {
    return this.service.createInsurance(ctx, dto);
  }

  @Patch('insurances/:id')
  updateInsurance(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateInsuranceDto) {
    return this.service.updateInsurance(ctx, id, dto);
  }

  @Delete('insurances/:id')
  removeInsurance(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.removeInsurance(ctx, id);
  }

  @RequireFeature('pharmacy_chifa')
  @Get('unclaimed')
  unclaimed(@PharmacyCtx() ctx: PharmacyContext, @Query() q: UnclaimedQueryDto) {
    return this.service.unclaimed(ctx, q);
  }

  @RequireFeature('pharmacy_chifa')
  @Get('summary')
  summary(@PharmacyCtx() ctx: PharmacyContext) {
    return this.service.summary(ctx);
  }

  @RequireFeature('pharmacy_chifa')
  @Get('rejected')
  rejected(@PharmacyCtx() ctx: PharmacyContext, @Query() q: RejectedQueryDto) {
    return this.service.rejected(ctx, q);
  }

  @RequireFeature('pharmacy_chifa')
  @Get('claims')
  listClaims(@PharmacyCtx() ctx: PharmacyContext, @Query() q: ClaimQueryDto) {
    return this.service.listClaims(ctx, q);
  }

  @RequireFeature('pharmacy_chifa')
  @Post('claims')
  createClaim(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: CreateClaimDto) {
    return this.service.createClaim(ctx, dto);
  }

  @RequireFeature('pharmacy_chifa')
  @Get('claims/:id')
  getClaim(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getClaim(ctx, id);
  }

  @RequireFeature('pharmacy_chifa')
  @Delete('claims/:id')
  deleteClaim(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.deleteClaim(ctx, id);
  }

  @RequireFeature('pharmacy_chifa')
  @Get('claims/:id/pdf')
  pdf(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.pdf(ctx, id);
  }

  @RequireFeature('pharmacy_chifa')
  @Get('claims/:id/export')
  export(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Query() q: ExportFormatDto) {
    return this.service.export(ctx, id, q.format ?? 'xlsx');
  }

  @RequireFeature('pharmacy_chifa')
  @Post('claims/:id/submit')
  submit(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.submit(ctx, id);
  }

  @RequireFeature('pharmacy_chifa')
  @Post('claims/:id/payment')
  payment(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ClaimPaymentDto) {
    return this.service.recordPayment(ctx, id, dto);
  }

  @RequireFeature('pharmacy_chifa')
  @Delete('lines/:id')
  removeLine(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.removeLine(ctx, id);
  }

  @RequireFeature('pharmacy_chifa')
  @Post('lines/:id/reclaim')
  reclaim(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.reclaim(ctx, id);
  }

  @RequireFeature('pharmacy_chifa')
  @Post('lines/:id/write-off')
  writeOff(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: WriteOffDto) {
    return this.service.writeOff(ctx, id, dto.reason);
  }
}
