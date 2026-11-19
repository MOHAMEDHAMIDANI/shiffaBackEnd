import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { staff_permission as P } from 'src/common/enum/all.enum';
import {
  PharmacyAccessGuard,
  PharmacyContext,
  PharmacyCtx,
  PharmacyPermission,
} from '../common/pharmacy-access.guard';
import { StockService } from './stock.service';
import { MovementQueryDto, StockAddDto, StockAdjustmentDto, StockTransferDto } from './dto/stock.dto';

/** Stock overview, movement ledger, adjustments (XpertPharm plan step 03). */
@ApiTags('Pharmacy · Stock')
@ApiBearerAuth()
@Controller('pharmacy/stock')
@UseGuards(AuthGuard, PharmacyAccessGuard)
export class StockController {
  constructor(private readonly service: StockService) {}

  @Get('summary')
  @PharmacyPermission(P.MANAGE_PHARMACY_STOCK, P.PHARMACY_REPORTS)
  summary(@PharmacyCtx() ctx: PharmacyContext) {
    return this.service.summary(ctx.clinicId, ctx.branchId);
  }

  /** Low / out / expiring lists (also used by the dashboard). */
  @Get('alerts')
  @PharmacyPermission()
  alerts(@PharmacyCtx() ctx: PharmacyContext) {
    return this.service.alerts(ctx.clinicId, 10, ctx.branchId);
  }

  @Get('movements')
  @PharmacyPermission(P.MANAGE_PHARMACY_STOCK, P.PHARMACY_REPORTS)
  movements(@PharmacyCtx() ctx: PharmacyContext, @Query() q: MovementQueryDto) {
    return this.service.movements(ctx.clinicId, q, ctx.branchId);
  }

  @Post('adjustments')
  @PharmacyPermission(P.MANAGE_PHARMACY_STOCK)
  adjust(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: StockAdjustmentDto) {
    return this.service.adjust(ctx, dto);
  }

  /** Stock already on the shelves, without a supplier order (opening balance). */
  @Post('add')
  @PharmacyPermission(P.MANAGE_PHARMACY_STOCK)
  add(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: StockAddDto) {
    return this.service.addStock(ctx, dto);
  }

  @Post('transfers')
  @PharmacyPermission(P.MANAGE_PHARMACY_STOCK)
  transfer(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: StockTransferDto) {
    return this.service.transfer(ctx, dto);
  }
}
