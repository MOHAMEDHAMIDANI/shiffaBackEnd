import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { staff_permission as P } from 'src/common/enum/all.enum';
import { PharmacyAccessGuard, PharmacyContext, PharmacyCtx, PharmacyPermission } from '../common/pharmacy-access.guard';
import { SalesService } from './sales.service';
import { CreateCustomerReturnDto, CreateSaleDto, HoldSaleDto, QuoteSaleDto, ReturnQueryDto, SaleQueryDto, VoidSaleDto } from './dto/sales.dto';

/** Counter sales, held carts, customer returns (plan step 06). */
@ApiTags('Pharmacy · Sales')
@ApiBearerAuth()
@Controller('pharmacy')
@UseGuards(AuthGuard, PharmacyAccessGuard)
@PharmacyPermission(P.PHARMACY_POS)
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Post('sales/quote')
  quote(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: QuoteSaleDto) {
    return this.sales.quote(ctx, dto);
  }

  @Post('sales')
  create(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: CreateSaleDto) {
    return this.sales.create(ctx, dto);
  }

  @RequireFeature('pharmacy_sales')
  @Get('sales')
  @PharmacyPermission(P.PHARMACY_POS, P.PHARMACY_REPORTS)
  list(@PharmacyCtx() ctx: PharmacyContext, @Query() q: SaleQueryDto) {
    return this.sales.list(ctx, q);
  }

  @Get('sales/held')
  listHeld(@PharmacyCtx() ctx: PharmacyContext) {
    return this.sales.listHeld(ctx);
  }

  @Post('sales/hold')
  hold(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: HoldSaleDto) {
    return this.sales.hold(ctx, dto.cart, dto.label);
  }

  @Delete('sales/held/:id')
  deleteHeld(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.deleteHeld(ctx, id);
  }

  /** Lookup by ticket number (scanned ticket QR: SHIFFA:SALE:number). */
  @Get('sales/by-number/:number')
  byNumber(@PharmacyCtx() ctx: PharmacyContext, @Param('number') number: string) {
    return this.sales.findByNumber(ctx.clinicId, number);
  }

  @Get('sales/:id')
  @PharmacyPermission(P.PHARMACY_POS, P.PHARMACY_REPORTS)
  get(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.get(ctx.clinicId, id);
  }

  @Get('sales/:id/ticket')
  @PharmacyPermission(P.PHARMACY_POS, P.PHARMACY_REPORTS)
  ticket(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.ticket(ctx.clinicId, id);
  }

  @RequireFeature('pharmacy_sales')
  @Post('sales/:id/void')
  void(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VoidSaleDto) {
    return this.sales.void(ctx, id, dto.reason);
  }

  @RequireFeature('pharmacy_returns')
  @Get('returns')
  returns(@PharmacyCtx() ctx: PharmacyContext, @Query() q: ReturnQueryDto) {
    return this.sales.listReturns(ctx.clinicId, q);
  }

  @RequireFeature('pharmacy_returns')
  @Get('returns/:id')
  getReturn(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.sales.getReturn(ctx.clinicId, id);
  }

  @RequireFeature('pharmacy_returns')
  @Post('returns')
  createReturn(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: CreateCustomerReturnDto) {
    return this.sales.createReturn(ctx, dto);
  }
}
