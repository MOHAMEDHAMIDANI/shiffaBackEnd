import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from 'src/auth/auth.guard';
import { staff_permission as P } from 'src/common/enum/all.enum';
import { PharmacyAccessGuard, PharmacyContext, PharmacyCtx, PharmacyPermission } from '../common/pharmacy-access.guard';
import { SuppliersService } from './suppliers.service';
import { PurchaseOrdersService } from './purchase-orders.service';
import { GoodsReceiptsService } from './goods-receipts.service';
import { SupplierReturnsService } from './supplier-returns.service';
import {
  CreateSupplierDto,
  GoodsReceiptQueryDto,
  PurchaseOrderQueryDto,
  SaveGoodsReceiptDto,
  SavePurchaseOrderDto,
  SaveSupplierReturnDto,
  SendPurchaseOrderDto,
  SuggestionQueryDto,
  SupplierPaymentDto,
  SupplierQueryDto,
  SupplierReturnQueryDto,
  UpdateSupplierDto,
} from './dto/purchasing.dto';

/** Suppliers, purchase orders, goods receipts, supplier returns (plan step 04). */
@ApiTags('Pharmacy · Purchasing')
@ApiBearerAuth()
@RequireFeature('pharmacy_purchasing')
@Controller('pharmacy')
@UseGuards(AuthGuard, PharmacyAccessGuard)
@PharmacyPermission(P.PHARMACY_PURCHASING)
export class PurchasingController {
  constructor(
    private readonly suppliers: SuppliersService,
    private readonly orders: PurchaseOrdersService,
    private readonly receipts: GoodsReceiptsService,
    private readonly supplierReturns: SupplierReturnsService,
  ) {}

  // ── Suppliers ──────────────────────────────────────────────────────────
  /** Readable by stock managers too (supplier pickers, lot origin). */
  @Get('suppliers')
  @PharmacyPermission(P.PHARMACY_PURCHASING, P.MANAGE_PHARMACY_STOCK)
  listSuppliers(@PharmacyCtx() ctx: PharmacyContext, @Query() q: SupplierQueryDto) {
    return this.suppliers.list(ctx.clinicId, q);
  }

  @Get('suppliers/:id')
  @PharmacyPermission(P.PHARMACY_PURCHASING, P.MANAGE_PHARMACY_STOCK)
  getSupplier(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.get(ctx.clinicId, id);
  }

  @Post('suppliers')
  createSupplier(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: CreateSupplierDto) {
    return this.suppliers.create(ctx, dto);
  }

  @Patch('suppliers/:id')
  updateSupplier(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSupplierDto) {
    return this.suppliers.update(ctx, id, dto);
  }

  @Delete('suppliers/:id')
  removeSupplier(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.remove(ctx, id);
  }

  @Get('suppliers/:id/ledger')
  supplierLedger(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.ledgerOf(ctx.clinicId, id);
  }

  @Post('suppliers/:id/payments')
  supplierPayment(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SupplierPaymentDto) {
    return this.suppliers.addPayment(ctx, id, dto);
  }

  @Get('suppliers/:id/stats')
  @PharmacyPermission(P.PHARMACY_PURCHASING, P.PHARMACY_REPORTS)
  supplierStats(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.stats(ctx.clinicId, id);
  }

  // ── Purchase orders ────────────────────────────────────────────────────
  @Get('purchase-orders')
  listOrders(@PharmacyCtx() ctx: PharmacyContext, @Query() q: PurchaseOrderQueryDto) {
    return this.orders.list(ctx.clinicId, q);
  }

  @Get('purchase-orders/suggestions')
  suggestions(@PharmacyCtx() ctx: PharmacyContext, @Query() q: SuggestionQueryDto) {
    return this.orders.suggestions(ctx.clinicId, q.supplierId);
  }

  @Get('purchase-orders/:id')
  getOrder(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.get(ctx.clinicId, id);
  }

  @Get('purchase-orders/:id/pdf')
  orderPdf(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.pdf(ctx.clinicId, id);
  }

  @Post('purchase-orders')
  createOrder(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: SavePurchaseOrderDto) {
    return this.orders.create(ctx, dto);
  }

  @Patch('purchase-orders/:id')
  updateOrder(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SavePurchaseOrderDto) {
    return this.orders.update(ctx, id, dto);
  }

  @Post('purchase-orders/:id/send')
  sendOrder(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SendPurchaseOrderDto) {
    return this.orders.send(ctx, id, dto);
  }

  @Post('purchase-orders/:id/cancel')
  cancelOrder(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.cancel(ctx, id);
  }

  @Delete('purchase-orders/:id')
  removeOrder(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.remove(ctx, id);
  }

  /** Creates a draft receipt pre-filled with what remains to be received. */
  @Post('purchase-orders/:id/receipts')
  receiveOrder(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.receipts.createFromOrder(ctx, id);
  }

  // ── Goods receipts ─────────────────────────────────────────────────────
  @Get('receipts')
  listReceipts(@PharmacyCtx() ctx: PharmacyContext, @Query() q: GoodsReceiptQueryDto) {
    return this.receipts.list(ctx.clinicId, q);
  }

  @Get('receipts/:id')
  getReceipt(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.receipts.get(ctx.clinicId, id);
  }

  @Post('receipts')
  createReceipt(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: SaveGoodsReceiptDto) {
    return this.receipts.create(ctx, dto);
  }

  @Patch('receipts/:id')
  updateReceipt(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveGoodsReceiptDto) {
    return this.receipts.update(ctx, id, dto);
  }

  @Post('receipts/:id/validate')
  validateReceipt(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.receipts.validate(ctx, id);
  }

  @Post('receipts/:id/cancel')
  cancelReceipt(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.receipts.cancel(ctx, id);
  }

  // ── Supplier returns ───────────────────────────────────────────────────
  @Get('supplier-returns')
  listReturns(@PharmacyCtx() ctx: PharmacyContext, @Query() q: SupplierReturnQueryDto) {
    return this.supplierReturns.list(ctx.clinicId, q);
  }

  @Get('supplier-returns/:id')
  getReturn(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.supplierReturns.get(ctx.clinicId, id);
  }

  @Post('supplier-returns')
  createReturn(@PharmacyCtx() ctx: PharmacyContext, @Body() dto: SaveSupplierReturnDto) {
    return this.supplierReturns.create(ctx, dto);
  }

  @Patch('supplier-returns/:id')
  updateReturn(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveSupplierReturnDto) {
    return this.supplierReturns.update(ctx, id, dto);
  }

  @Post('supplier-returns/:id/validate')
  validateReturn(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.supplierReturns.validate(ctx, id);
  }

  @Post('supplier-returns/:id/cancel')
  cancelReturn(@PharmacyCtx() ctx: PharmacyContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.supplierReturns.cancel(ctx, id);
  }
}
