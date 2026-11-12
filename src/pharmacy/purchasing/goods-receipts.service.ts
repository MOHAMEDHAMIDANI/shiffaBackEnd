import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { PharmacyContext, requireBranch } from '../common/pharmacy-access.guard';
import { buildExport } from '../common/export.util';
import { PharmacySequenceService } from '../sequence/pharmacy-sequence.service';
import { PharmacyDocType } from '../sequence/pharmacy-sequence.entity';
import { PharmacySettingsService } from '../settings/pharmacy-settings.service';
import { PricingService } from '../pricing/pricing.service';
import { StockLedgerService, todayIso } from '../stock/stock-ledger.service';
import { MovementSourceType, MovementType } from '../stock/entity/pharmacy-stock-movement.entity';
import { PharmacyProductEntity, PriceMode } from '../products/entity/pharmacy-product.entity';
import { PharmacySupplierEntity, SupplierLedgerType } from './entity/supplier.entity';
import { PurchaseOrderEntity, PurchaseOrderItemEntity, PurchaseOrderStatus } from './entity/purchase-order.entity';
import { GoodsReceiptEntity, GoodsReceiptItemEntity, GoodsReceiptStatus } from './entity/goods-receipt.entity';
import { SupplierLedgerService } from './supplier-ledger.service';
import { documentTotals, effectiveUnitCost, lineTotals } from './purchasing-math';
import { GoodsReceiptQueryDto, SaveGoodsReceiptDto } from './dto/purchasing.dto';

@Injectable()
export class GoodsReceiptsService {
  constructor(
    @InjectRepository(GoodsReceiptEntity)
    private readonly receipts: Repository<GoodsReceiptEntity>,
    private readonly ledger: StockLedgerService,
    private readonly supplierLedger: SupplierLedgerService,
    private readonly sequences: PharmacySequenceService,
    private readonly settings: PharmacySettingsService,
    private readonly pricing: PricingService,
  ) {}

  async list(clinicId: string, q: GoodsReceiptQueryDto) {
    const qb = this.receipts
      .createQueryBuilder('r')
      .leftJoinAndSelect('r.supplier', 's')
      .where('r.clinic_id = :clinicId AND r.deleted_at IS NULL', { clinicId });
    if (q.status) qb.andWhere('r.status = :status', { status: q.status });
    if (q.supplierId) qb.andWhere('r.supplier_id = :sid', { sid: q.supplierId });
    if (q.purchaseOrderId) qb.andWhere('r.purchase_order_id = :po', { po: q.purchaseOrderId });
    if (q.q?.trim()) {
      qb.andWhere('(r.number ILIKE :like OR r.supplier_invoice_number ILIKE :like OR s.name ILIKE :like)', { like: `%${q.q.trim()}%` });
    }
    qb.orderBy('r.createdAt', 'DESC').addOrderBy('r.id', 'DESC');

    if (q.format) {
      const rows = await qb.take(10000).getMany();
      return buildExport(
        rows,
        [
          { header: 'N°', value: (r) => r.number },
          { header: 'Date', value: (r) => r.receiptDate },
          { header: 'Fournisseur', value: (r) => r.supplier?.name },
          { header: 'Facture fournisseur', value: (r) => r.supplierInvoiceNumber },
          { header: 'Statut', value: (r) => r.status },
          { header: 'Total HT', value: (r) => r.totalHT },
          { header: 'TVA', value: (r) => r.totalTVA },
          { header: 'Total TTC', value: (r) => r.totalTTC },
        ],
        `receptions-${new Date().toISOString().slice(0, 10)}`,
        q.format,
      );
    }
    const page = q.page ?? 1;
    const limit = q.limit ?? 25;
    const [items, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
    return { items, total, page, limit };
  }

  async get(clinicId: string, id: string) {
    const receipt = await this.receipts.findOne({
      where: { id, clinicId },
      relations: { supplier: true, items: { product: true } },
      order: { items: { position: 'ASC' } },
    });
    if (!receipt) throw new NotFoundException('Receipt not found');
    return receipt;
  }

  /** Draft receipt; when created from an order, unspecified lines default to the remaining quantities. */
  async create(ctx: PharmacyContext, dto: SaveGoodsReceiptDto) {
    const id = await this.ledger.transaction(async ({ manager }) => {
      if (dto.purchaseOrderId) await this.assertOrderOpen(manager, ctx.clinicId, dto.purchaseOrderId, dto.supplierId);
      const number = await this.sequences.next(manager, ctx.clinicId, PharmacyDocType.GR);
      const receipt = manager.create(GoodsReceiptEntity, {
        clinicId: ctx.clinicId,
        number,
        supplierId: dto.supplierId,
        purchaseOrderId: dto.purchaseOrderId ?? null,
        branchId: dto.branchId ?? requireBranch(ctx),
        status: GoodsReceiptStatus.DRAFT,
        receiptDate: dto.receiptDate ?? todayIso(),
        supplierInvoiceNumber: dto.supplierInvoiceNumber ?? null,
        supplierInvoiceDate: dto.supplierInvoiceDate ?? null,
        deliveryNoteNumber: dto.deliveryNoteNumber ?? null,
        notes: dto.notes ?? null,
        createdById: ctx.userId,
        updatedById: ctx.userId,
      });
      receipt.items = await this.buildItems(manager, ctx.clinicId, dto);
      Object.assign(receipt, documentTotals(receipt.items.map(toLine)));
      const saved = await manager.save(GoodsReceiptEntity, receipt);
      return saved.id;
    }, ctx.branchId);
    return this.get(ctx.clinicId, id);
  }

  /** Builds a draft receipt pre-filled with what remains to receive on an order. */
  async createFromOrder(ctx: PharmacyContext, orderId: string) {
    const order = await this.receipts.manager.findOne(PurchaseOrderEntity, {
      where: { id: orderId, clinicId: ctx.clinicId },
      relations: { items: true },
    });
    if (!order) throw new NotFoundException('Purchase order not found');
    const remaining = (order.items ?? [])
      .filter((i) => i.qtyOrdered > i.qtyReceived)
      .sort((a, b) => a.position - b.position);
    if (!remaining.length) throw new BadRequestException('Everything on this order has already been received');
    return this.create(ctx, {
      supplierId: order.supplierId,
      purchaseOrderId: order.id,
      branchId: order.branchId ?? undefined,
      items: remaining.map((i) => ({
        productId: i.productId,
        purchaseOrderItemId: i.id,
        qtyReceived: i.qtyOrdered - i.qtyReceived,
        unitPriceHT: i.unitPriceHT,
        tvaRate: i.tvaRate,
        discountRate: i.discountRate,
      })),
    });
  }

  async update(ctx: PharmacyContext, id: string, dto: SaveGoodsReceiptDto) {
    await this.ledger.transaction(async ({ manager }) => {
      const receipt = await this.lockDraft(manager, ctx.clinicId, id);
      if (dto.purchaseOrderId) await this.assertOrderOpen(manager, ctx.clinicId, dto.purchaseOrderId, dto.supplierId);
      await manager.delete(GoodsReceiptItemEntity, { receiptId: id });
      const items = await this.buildItems(manager, ctx.clinicId, dto);
      Object.assign(receipt, {
        supplierId: dto.supplierId,
        purchaseOrderId: dto.purchaseOrderId ?? receipt.purchaseOrderId,
        branchId: dto.branchId ?? receipt.branchId,
        receiptDate: dto.receiptDate ?? receipt.receiptDate,
        supplierInvoiceNumber: dto.supplierInvoiceNumber ?? null,
        supplierInvoiceDate: dto.supplierInvoiceDate ?? null,
        deliveryNoteNumber: dto.deliveryNoteNumber ?? null,
        notes: dto.notes ?? null,
        updatedById: ctx.userId,
        ...documentTotals(items.map(toLine)),
      });
      await manager.save(GoodsReceiptEntity, receipt);
      await manager.save(GoodsReceiptItemEntity, items.map((i) => ({ ...i, receiptId: id })));
    }, ctx.branchId);
    return this.get(ctx.clinicId, id);
  }

  async cancel(ctx: PharmacyContext, id: string) {
    await this.ledger.transaction(async ({ manager }) => {
      const receipt = await this.lockDraft(manager, ctx.clinicId, id);
      receipt.status = GoodsReceiptStatus.CANCELLED;
      receipt.updatedById = ctx.userId;
      await manager.save(GoodsReceiptEntity, receipt);
    }, ctx.branchId);
    return this.get(ctx.clinicId, id);
  }

  /**
   * Validates a receipt (irreversible; corrections go through a supplier
   * return or an adjustment):
   *  1. each line → lot created/incremented via the ledger (RECEIPT), cost
   *     including free units; expired batches are refused;
   *  2. product purchase price / PPA / SHP updated and sale price recomputed;
   *  3. purchase order received quantities + status;
   *  4. supplier account debited with the receipt total (TTC).
   */
  async validate(ctx: PharmacyContext, id: string) {
    await this.ledger.transaction(async (tx) => {
      const { manager } = tx;
      const receipt = await this.lockDraft(manager, ctx.clinicId, id);
      // Lots are created in the receipt's branch
      tx.branchId = receipt.branchId ?? tx.branchId;
      const items = await manager.find(GoodsReceiptItemEntity, { where: { receiptId: id }, order: { position: 'ASC' } });
      const lines = items.filter((i) => i.qtyReceived + i.qtyFree > 0);
      if (!lines.length) throw new BadRequestException('The receipt has no quantities');
      const today = todayIso();
      for (const line of lines) {
        if (line.expiryDate && line.expiryDate < today) {
          const p = await manager.findOne(PharmacyProductEntity, { where: { id: line.productId } });
          throw new BadRequestException(`${p?.name ?? 'Product'}: batch ${line.batchNumber ?? ''} is already expired`);
        }
      }

      const settings = await this.settings.get(ctx.clinicId);
      const source = { type: MovementSourceType.PURCHASE_RECEIPT, id: receipt.id, number: receipt.number };

      for (const line of lines) {
        const unitCost = effectiveUnitCost({
          qty: line.qtyReceived,
          qtyFree: line.qtyFree,
          unitPriceHT: line.unitPriceHT,
          discountRate: line.discountRate,
        });
        const lot = await this.ledger.in(tx, {
          clinicId: ctx.clinicId,
          userId: ctx.userId,
          type: MovementType.RECEIPT,
          source,
          productId: line.productId,
          qty: line.qtyReceived + line.qtyFree,
          unitCost,
          newLot: {
            batchNumber: line.batchNumber,
            expiryDate: line.expiryDate,
            purchasePrice: unitCost,
            ppaOnBox: line.ppaOnBox,
            supplierId: receipt.supplierId,
            receiptId: receipt.id,
            branchId: receipt.branchId,
          },
        });
        line.lotId = lot.id;
        await manager.save(GoodsReceiptItemEntity, line);

        // Prices: re-read the product (the ledger just updated its average cost)
        const product = await manager.findOneOrFail(PharmacyProductEntity, { where: { id: line.productId, clinicId: ctx.clinicId } });
        let changed = false;
        if (!product.defaultSupplierId) { product.defaultSupplierId = receipt.supplierId; changed = true; }
        if (line.updateProductPrice) {
          const discounted = lineTotals({ qty: 1, unitPriceHT: line.unitPriceHT, discountRate: line.discountRate }).htCents / 100;
          product.purchasePriceHT = discounted;
          if (line.ppaOnBox !== null && line.ppaOnBox !== undefined) product.ppa = line.ppaOnBox;
          if (line.shp !== null && line.shp !== undefined) product.shp = line.shp;
          if (product.priceMode === PriceMode.MANUAL && product.ppa && product.salePrice === 0) product.priceMode = PriceMode.PPA_SHP;
          if (product.priceMode !== PriceMode.MANUAL) product.salePrice = this.pricing.computeSalePrice(product, settings);
          changed = true;
        }
        if (changed) {
          product.updatedById = ctx.userId;
          await manager.save(PharmacyProductEntity, product);
        }
      }

      if (receipt.purchaseOrderId) await this.applyToOrder(manager, ctx, receipt.purchaseOrderId, lines);

      receipt.status = GoodsReceiptStatus.VALIDATED;
      receipt.validatedAt = new Date();
      receipt.validatedById = ctx.userId;
      receipt.updatedById = ctx.userId;
      await manager.save(GoodsReceiptEntity, receipt);

      if (receipt.totalTTC > 0) {
        await this.supplierLedger.post(manager, {
          clinicId: ctx.clinicId,
          supplierId: receipt.supplierId,
          type: SupplierLedgerType.INVOICE,
          amount: receipt.totalTTC,
          userId: ctx.userId,
          reference: receipt.supplierInvoiceNumber,
          entryDate: receipt.supplierInvoiceDate ?? receipt.receiptDate,
          source: { type: 'GOODS_RECEIPT', id: receipt.id, number: receipt.number },
        });
      }
    }, ctx.branchId);
    return this.get(ctx.clinicId, id);
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  private async applyToOrder(manager: EntityManager, ctx: PharmacyContext, orderId: string, lines: GoodsReceiptItemEntity[]) {
    const order = await manager
      .getRepository(PurchaseOrderEntity)
      .createQueryBuilder('o')
      .setLock('pessimistic_write')
      .where('o.id = :id AND o.clinic_id = :clinicId', { id: orderId, clinicId: ctx.clinicId })
      .getOne();
    if (!order) return;
    const orderItems = await manager.find(PurchaseOrderItemEntity, { where: { orderId } });
    for (const line of lines) {
      const oi =
        orderItems.find((i) => i.id === line.purchaseOrderItemId) ??
        orderItems.find((i) => i.productId === line.productId);
      if (oi) oi.qtyReceived += line.qtyReceived; // free units are not counted against the order
    }
    await manager.save(PurchaseOrderItemEntity, orderItems);
    const complete = orderItems.every((i) => i.qtyReceived >= i.qtyOrdered);
    const any = orderItems.some((i) => i.qtyReceived > 0);
    if (order.status !== PurchaseOrderStatus.CANCELLED) {
      order.status = complete ? PurchaseOrderStatus.RECEIVED : any ? PurchaseOrderStatus.PARTIALLY_RECEIVED : order.status;
      order.updatedById = ctx.userId;
      await manager.save(PurchaseOrderEntity, order);
    }
  }

  private async buildItems(manager: EntityManager, clinicId: string, dto: SaveGoodsReceiptDto): Promise<GoodsReceiptItemEntity[]> {
    const supplier = await manager.findOne(PharmacySupplierEntity, { where: { id: dto.supplierId, clinicId } });
    if (!supplier) throw new BadRequestException('Unknown supplier');
    const ids = [...new Set(dto.items.map((i) => i.productId))];
    const products = ids.length ? await manager.find(PharmacyProductEntity, { where: { id: In(ids), clinicId } }) : [];
    if (products.length !== ids.length) throw new BadRequestException('Unknown product in the receipt');
    const byId = new Map(products.map((p) => [p.id, p]));
    return dto.items.map((i, position) => {
      const p = byId.get(i.productId)!;
      const unitPriceHT = i.unitPriceHT ?? Number(p.purchasePriceHT) ?? 0;
      const tvaRate = i.tvaRate ?? Number(p.tvaRate) ?? 0;
      const discountRate = i.discountRate ?? 0;
      return manager.create(GoodsReceiptItemEntity, {
        productId: p.id,
        purchaseOrderItemId: i.purchaseOrderItemId ?? null,
        batchNumber: i.batchNumber?.trim() || null,
        expiryDate: i.expiryDate ?? null,
        qtyReceived: i.qtyReceived,
        qtyFree: i.qtyFree ?? 0,
        unitPriceHT,
        tvaRate,
        discountRate,
        ppaOnBox: i.ppaOnBox ?? null,
        shp: i.shp ?? null,
        updateProductPrice: i.updateProductPrice ?? true,
        lineTotalHT: lineTotals({ qty: i.qtyReceived, unitPriceHT, discountRate }).htCents / 100,
        position,
      });
    });
  }

  private async lockDraft(manager: EntityManager, clinicId: string, id: string) {
    const receipt = await manager
      .getRepository(GoodsReceiptEntity)
      .createQueryBuilder('r')
      .setLock('pessimistic_write')
      .where('r.id = :id AND r.clinic_id = :clinicId AND r.deleted_at IS NULL', { id, clinicId })
      .getOne();
    if (!receipt) throw new NotFoundException('Receipt not found');
    if (receipt.status !== GoodsReceiptStatus.DRAFT) throw new BadRequestException('Only draft receipts can be changed');
    return receipt;
  }

  private async assertOrderOpen(manager: EntityManager, clinicId: string, orderId: string, supplierId: string) {
    const order = await manager.findOne(PurchaseOrderEntity, { where: { id: orderId, clinicId } });
    if (!order) throw new BadRequestException('Unknown purchase order');
    if (order.supplierId !== supplierId) throw new BadRequestException('The order belongs to another supplier');
    if (order.status === PurchaseOrderStatus.CANCELLED || order.status === PurchaseOrderStatus.RECEIVED) {
      throw new BadRequestException('This order is closed');
    }
  }
}

function toLine(i: GoodsReceiptItemEntity) {
  return { qty: i.qtyReceived, unitPriceHT: i.unitPriceHT, discountRate: i.discountRate, tvaRate: i.tvaRate };
}
