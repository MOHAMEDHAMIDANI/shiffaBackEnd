import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req, SetMetadata, UseGuards } from '@nestjs/common';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type, staff_permission as P } from 'src/common/enum/all.enum';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { PharmacyAccessGuard, PharmacyContext, PharmacyCtx, PharmacyPermission } from '../common/pharmacy-access.guard';
import { CreditsService } from './credits.service';
import { AccountQueryDto, CreateAccountDto, CreditAdjustDto, CreditPaymentDto, LedgerQueryDto, UpdateAccountDto } from './dto/credits.dto';

/** Customer credit accounts (plan step 13). */
@ApiTags('Pharmacy · Credits')
@ApiBearerAuth()
@Controller('pharmacy/credits')
@UseGuards(AuthGuard, PharmacyAccessGuard)
@PharmacyPermission(P.PHARMACY_CREDITS)
export class CreditsController {
  constructor(private readonly service: CreditsService) {}

  @RequireFeature('pharmacy_credits')
  @Get('summary')
  summary(@PharmacyCtx() ctx: PharmacyContext) {
    return this.service.summary(ctx);
  }

  /** The POS customer picker searches accounts too. */
  @Get('accounts')
  @PharmacyPermission(P.PHARMACY_CREDITS, P.PHARMACY_POS, P.DISPENSE_MEDICATION)
  list(@PharmacyCtx() ctx: PharmacyContext, @Query() q: AccountQueryDto) {
    return this.service.list(ctx, q);
  }

  @Post('accounts')
  create(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: CreateAccountDto) {
    return this.service.create(ctx, dto);
  }

  @Get('accounts/:id')
  @PharmacyPermission(P.PHARMACY_CREDITS, P.PHARMACY_POS, P.DISPENSE_MEDICATION)
  get(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(ctx, id);
  }

  @Patch('accounts/:id')
  update(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAccountDto) {
    return this.service.update(ctx, id, dto);
  }

  @RequireFeature('pharmacy_credits')
  @Get('accounts/:id/ledger')
  ledger(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Query() q: LedgerQueryDto) {
    return this.service.entries(ctx, id, q);
  }

  @Get('accounts/:id/unpaid-sales')
  unpaid(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.unpaidSales(ctx, id);
  }

  @RequireFeature('pharmacy_credits')
  @Post('accounts/:id/payments')
  pay(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreditPaymentDto) {
    return this.service.pay(ctx, id, dto);
  }

  @RequireFeature('pharmacy_credits')
  @Post('accounts/:id/adjust')
  adjust(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreditAdjustDto) {
    return this.service.adjust(ctx, id, dto);
  }

  @RequireFeature('pharmacy_credits')
  @Get('accounts/:id/statement.pdf')
  statement(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.statement(ctx, id);
  }
}

/** The patient sees their balance where the pharmacy allows it (read-only). */
@ApiTags('Patient · Pharmacy')
@ApiBearerAuth()
@Controller('my-pharmacy')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.USER, role_type.PATIENT)
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
export class PatientBalancesController {
  constructor(private readonly service: CreditsService) {}

  @RequireFeature('pharmacy_credits')
  @Get('balances')
  balances(@Req() req: any) {
    return this.service.patientBalances(req.user.sub || req.user.id);
  }
}
