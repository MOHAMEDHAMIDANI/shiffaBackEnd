import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, EntityManager } from 'typeorm';
import {
  PharmacyProductEntity,
  ProductStatus,
  ProductStockStatus,
} from '../products/entity/pharmacy-product.entity';
import { LotStatus, PharmacyLotEntity, UNKNOWN_BATCH } from '../products/entity/pharmacy-lot.entity';
import {
  MovementSourceType,
  MovementType,
  PharmacyStockMovementEntity,
  REASON_REQUIRED,
} from './entity/pharmacy-stock-movement.entity';
import { PricingService } from '../pricing/pricing.service';
import { queryRows } from 'src/common/utils/query-rows';

/**
 * THE ONLY WRITER OF STOCK QUANTITIES (XpertPharm plan step 03).
 *
 * Every method takes a LedgerTx so it joins the caller's transaction (a sale,
 * a receipt, a dispense…). Lots are row-locked (SELECT … FOR UPDATE), every
 * change writes an append-only movement, and product aggregates are refreshed.
 * Domain events are collected and emitted only after the transaction commits.
 */

export interface LedgerEvent {
  name: string;
  payload: Record<string, unknown>;
}

export interface LedgerTx {
  manager: EntityManager;
  events: LedgerEvent[];
  /**
   * Branch whose stock is used (branch scoping). FEFO and reservations only
   * take this branch's lots; new lots are created in it. Null = whole pharmacy
   * (jobs, "all branches" view); new lots then go to the main branch.
   */
  branchId?: string | null;
}

export interface MovementSource {
  type: MovementSourceType;
  id?: string | null;
  number?: string | null;
}

export interface OutLine {
  productId: string;
  /** Specific lot (scanned DataMatrix / chosen by user); otherwise FEFO. */
  lotId?: string | null;
  qty: number;
  unitPrice?: number | null;
}

export interface Allocation {
  productId: string;
  lotId: string;
  qty: number;
  unitCost: number;
  batchNumber: string;
  expiryDate: string | null;
}

export interface NewLotInput {
  batchNumber?: string | null;
  expiryDate?: string | null;
  purchasePrice?: number;
  ppaOnBox?: number | null;
  supplierId?: string | null;
  receiptId?: string | null;
  branchId?: string | null;
}

export class InsufficientStockException extends BadRequestException {
  constructor(productId: string, productName: string | null, requested: number, available: number) {
    super({
      code: 'INSUFFICIENT_STOCK',
      message: `Insufficient stock for ${productName ?? productId}: requested ${requested}, available ${available}`,
      productId,
      productName,
      requested,
      available,
    });
  }
}

/** Event consumed by PharmacyStockAlertListener (resolves recipients → notifications). */
export const PHARMACY_STOCK_ALERT_EVENT = 'pharmacy_stock.alert';

const INBOUND_TYPES = new Set<MovementType>([
  MovementType.RECEIPT,
  MovementType.CUSTOMER_RETURN,
  MovementType.ADJUSTMENT_IN,
  MovementType.INVENTORY_GAIN,
  MovementType.OPENING_BALANCE,
  MovementType.TRANSFER_IN,
]);
/** Inbound types that change the weighted average cost (transfers keep it). */
const COST_TYPES = new Set<MovementType>([MovementType.RECEIPT, MovementType.OPENING_BALANCE]);

@Injectable()
export class StockLedgerService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
    private readonly pricing: PricingService,
  ) {}

  /** Runs `fn` in a DB transaction (scoped to `branchId` when given) and emits collected events after commit. */
  async transaction<T>(fn: (tx: LedgerTx) => Promise<T>, branchId: string | null = null): Promise<T> {
    const events: LedgerEvent[] = [];
    const result = await this.dataSource.transaction((manager) => fn({ manager, events, branchId }));
    for (const e of events) this.eventEmitter.emit(e.name, e.payload);
    return result;
  }

  // ───────────────────────────────────────────────────────────────────────
  //  OUT (sale, dispense, supplier return, breakage, write-off…)
  // ───────────────────────────────────────────────────────────────────────

  async out(
    tx: LedgerTx,
    args: {
      clinicId: string;
      userId: string | null;
      type: MovementType;
      source: MovementSource;
      lines: OutLine[];
      reason?: string | null;
      /** Override pharmacy setting (e.g. corrections). Defaults to settings.allowNegativeStock. */
      allowNegative?: boolean;
    },
  ): Promise<Allocation[]> {
    if (INBOUND_TYPES.has(args.type)) throw new BadRequestException(`${args.type} is not an outbound movement`);
    this.assertReason(args.type, args.reason);
    const allowNegative = args.allowNegative ?? (await this.allowNegativeStock(tx, args.clinicId));

    // Stable lock order across concurrent transactions: by product, then explicit lots first.
    const lines = [...args.lines]
      .filter((l) => l.qty > 0)
      .sort((a, b) => a.productId.localeCompare(b.productId) || String(a.lotId ?? '~').localeCompare(String(b.lotId ?? '~')));
    if (!lines.length) return [];
    await this.assertNotFrozen(tx, args.clinicId, [...new Set(lines.map((l) => l.productId))]);

    const allocations: Allocation[] = [];
    for (const line of lines) {
      this.assertPositiveInt(line.qty);
      const picks = line.lotId
        ? await this.pickExplicitLot(tx, args.clinicId, line, allowNegative)
        : await this.allocateFefo(tx, args.clinicId, line.productId, line.qty, allowNegative);

      for (const pick of picks) {
        const before = pick.lot.quantity;
        pick.lot.quantity = before - pick.qty;
        if (pick.lot.quantity === 0 && pick.lot.status === LotStatus.ACTIVE) {
          pick.lot.status = LotStatus.EXHAUSTED;
        }
        await tx.manager.save(PharmacyLotEntity, pick.lot);
        await this.writeMovement(tx, {
          clinicId: args.clinicId,
          lot: pick.lot,
          type: args.type,
          qtyDelta: -pick.qty,
          qtyBefore: before,
          unitCost: Number(pick.lot.purchasePrice) || 0,
          unitPrice: line.unitPrice ?? null,
          source: args.source,
          userId: args.userId,
          reason: args.reason ?? null,
        });
        allocations.push({
          productId: line.productId,
          lotId: pick.lot.id,
          qty: pick.qty,
          unitCost: Number(pick.lot.purchasePrice) || 0,
          batchNumber: pick.lot.batchNumber,
          expiryDate: pick.lot.expiryDate,
        });
      }
    }

    for (const productId of new Set(lines.map((l) => l.productId))) {
      await this.refreshProductAggregate(tx, args.clinicId, productId);
    }
    return allocations;
  }

  /**
   * FEFO: earliest expiry first (unknown expiry last), skipping expired and
   * quarantined lots. Locks the candidate lots.
   */
  async allocateFefo(
    tx: LedgerTx,
    clinicId: string,
    productId: string,
    qty: number,
    allowNegative = false,
  ): Promise<Array<{ lot: PharmacyLotEntity; qty: number }>> {
    const lots = await tx.manager
      .getRepository(PharmacyLotEntity)
      .createQueryBuilder('l')
      .setLock('pessimistic_write')
      .where('l.clinic_id = :clinicId AND l.product_id = :productId', { clinicId, productId })
      .andWhere('l.status IN (:...statuses)', { statuses: [LotStatus.ACTIVE, LotStatus.EXHAUSTED] })
      .andWhere('(l.expiry_date IS NULL OR l.expiry_date >= CURRENT_DATE)')
      .andWhere('l.deleted_at IS NULL')
      .andWhere(tx.branchId ? 'l.branch_id = :branchId' : '1=1', { branchId: tx.branchId })
      .orderBy('l.expiry_date', 'ASC', 'NULLS LAST')
      .addOrderBy('l.received_at', 'ASC')
      .getMany();

    const picks = planFefo(lots, qty);
    const allocated = picks.reduce((s, p) => s + p.qty, 0);
    if (allocated < qty) {
      const missing = qty - allocated;
      if (allowNegative && lots.length) {
        // Drive the newest lot negative; it is flagged "à régulariser" on the product.
        const newest = lots[lots.length - 1]!;
        const existing = picks.find((p) => p.lot.id === newest.id);
        if (existing) existing.qty += missing;
        else picks.push({ lot: newest, qty: missing });
      } else {
        const product = await tx.manager.findOne(PharmacyProductEntity, { where: { id: productId, clinicId } });
        throw new InsufficientStockException(productId, product?.name ?? null, qty, allocated);
      }
    }
    return picks;
  }

  private async pickExplicitLot(
    tx: LedgerTx,
    clinicId: string,
    line: OutLine,
    allowNegative: boolean,
  ): Promise<Array<{ lot: PharmacyLotEntity; qty: number }>> {
    const lot = await this.lockLot(tx, clinicId, line.lotId!);
    if (lot.productId !== line.productId) throw new BadRequestException('Lot does not belong to this product');
    this.assertLotInBranch(tx, lot);
    if (lot.status === LotStatus.QUARANTINE) throw new BadRequestException(`Lot ${lot.batchNumber} is in quarantine`);
    if (lot.status === LotStatus.EXPIRED || (lot.expiryDate && lot.expiryDate < todayIso())) {
      throw new BadRequestException(`Lot ${lot.batchNumber} is expired`);
    }
    const available = lot.quantity - lot.reservedQty;
    if (available < line.qty && !allowNegative) {
      const product = await tx.manager.findOne(PharmacyProductEntity, { where: { id: line.productId, clinicId } });
      throw new InsufficientStockException(line.productId, product?.name ?? null, line.qty, Math.max(0, available));
    }
    return [{ lot, qty: line.qty }];
  }

  // ───────────────────────────────────────────────────────────────────────
  //  RESERVATIONS (patient requests): reservedQty changes, quantity does not
  // ───────────────────────────────────────────────────────────────────────

  /** Holds stock FEFO. Throws InsufficientStockException when not enough is available. */
  async reserve(
    tx: LedgerTx,
    args: { clinicId: string; userId: string | null; source: MovementSource; lines: Array<{ productId: string; qty: number }> },
  ): Promise<Array<{ productId: string; lotId: string; qty: number }>> {
    const lines = [...args.lines].filter((l) => l.qty > 0).sort((a, b) => a.productId.localeCompare(b.productId));
    const held: Array<{ productId: string; lotId: string; qty: number }> = [];
    for (const line of lines) {
      this.assertPositiveInt(line.qty);
      for (const pick of await this.allocateFefo(tx, args.clinicId, line.productId, line.qty, false)) {
        const before = pick.lot.reservedQty;
        pick.lot.reservedQty = before + pick.qty;
        await tx.manager.save(PharmacyLotEntity, pick.lot);
        await this.writeMovement(tx, {
          clinicId: args.clinicId,
          lot: pick.lot,
          type: MovementType.RESERVATION,
          qtyDelta: pick.qty,
          qtyBefore: before,
          unitCost: Number(pick.lot.purchasePrice) || 0,
          unitPrice: null,
          source: args.source,
          userId: args.userId,
          reason: null,
        });
        held.push({ productId: line.productId, lotId: pick.lot.id, qty: pick.qty });
      }
    }
    for (const productId of new Set(lines.map((l) => l.productId))) {
      await this.refreshProductAggregate(tx, args.clinicId, productId);
    }
    return held;
  }

  /** Gives back what reserve() held. Safe to call twice: never releases more than is reserved. */
  async release(
    tx: LedgerTx,
    args: { clinicId: string; userId: string | null; source: MovementSource; holds: Array<{ lotId: string; qty: number }> },
  ): Promise<void> {
    const holds = [...args.holds].filter((h) => h.qty > 0).sort((a, b) => a.lotId.localeCompare(b.lotId));
    const products = new Set<string>();
    for (const hold of holds) {
      const lot = await tx.manager
        .getRepository(PharmacyLotEntity)
        .createQueryBuilder('l')
        .setLock('pessimistic_write')
        .where('l.id = :id AND l.clinic_id = :clinicId', { id: hold.lotId, clinicId: args.clinicId })
        .getOne();
      if (!lot) continue;
      const qty = Math.min(hold.qty, lot.reservedQty);
      if (qty <= 0) continue;
      const before = lot.reservedQty;
      lot.reservedQty = before - qty;
      await tx.manager.save(PharmacyLotEntity, lot);
      await this.writeMovement(tx, {
        clinicId: args.clinicId,
        lot,
        type: MovementType.RELEASE,
        qtyDelta: -qty,
        qtyBefore: before,
        unitCost: Number(lot.purchasePrice) || 0,
        unitPrice: null,
        source: args.source,
        userId: args.userId,
        reason: null,
      });
      products.add(lot.productId);
    }
    for (const productId of products) await this.refreshProductAggregate(tx, args.clinicId, productId);
  }

  // ───────────────────────────────────────────────────────────────────────
  //  IN (receipt, opening balance, customer return, adjustment in…)
  // ───────────────────────────────────────────────────────────────────────

  async in(
    tx: LedgerTx,
    args: {
      clinicId: string;
      userId: string | null;
      type: MovementType;
      source: MovementSource;
      productId: string;
      qty: number;
      /** Unit cost of the incoming units (receipt price incl. free units effect). */
      unitCost: number;
      lotId?: string | null;
      newLot?: NewLotInput;
      reason?: string | null;
    },
  ): Promise<PharmacyLotEntity> {
    if (!INBOUND_TYPES.has(args.type)) throw new BadRequestException(`${args.type} is not an inbound movement`);
    this.assertReason(args.type, args.reason);
    this.assertPositiveInt(args.qty);

    const product = await tx.manager
      .getRepository(PharmacyProductEntity)
      .createQueryBuilder('p')
      .setLock('pessimistic_write')
      .where('p.id = :id AND p.clinic_id = :clinicId AND p.deleted_at IS NULL', { id: args.productId, clinicId: args.clinicId })
      .getOne();
    if (!product) throw new NotFoundException('Product not found');

    let lot: PharmacyLotEntity;
    if (args.lotId) {
      lot = await this.lockLot(tx, args.clinicId, args.lotId);
      if (lot.productId !== product.id) throw new BadRequestException('Lot does not belong to this product');
    } else {
      lot = await this.findOrCreateLot(tx, args.clinicId, product.id, args.newLot ?? {}, args.unitCost);
    }

    if (COST_TYPES.has(args.type)) {
      const sellable = Math.max(0, product.totalQuantity);
      product.averageCost = this.pricing.weightedAverageCost(sellable, Number(product.averageCost) || 0, args.qty, args.unitCost);
      await tx.manager.save(PharmacyProductEntity, product);
      // Lot cost: weighted when topping up an existing lot with the same batch.
      lot.purchasePrice = this.pricing.weightedAverageCost(Math.max(0, lot.quantity), Number(lot.purchasePrice) || 0, args.qty, args.unitCost);
    }

    const before = lot.quantity;
    lot.quantity = before + args.qty;
    if (lot.status === LotStatus.EXHAUSTED && lot.quantity > 0) lot.status = LotStatus.ACTIVE;
    if (lot.expiryDate && lot.expiryDate < todayIso() && lot.status === LotStatus.ACTIVE) lot.status = LotStatus.EXPIRED;
    lot = await tx.manager.save(PharmacyLotEntity, lot);

    await this.writeMovement(tx, {
      clinicId: args.clinicId,
      lot,
      type: args.type,
      qtyDelta: args.qty,
      qtyBefore: before,
      unitCost: args.unitCost,
      unitPrice: null,
      source: args.source,
      userId: args.userId,
      reason: args.reason ?? null,
    });
    await this.refreshProductAggregate(tx, args.clinicId, product.id);
    return lot;
  }

  // ───────────────────────────────────────────────────────────────────────
  //  Adjustments & lot status
  // ───────────────────────────────────────────────────────────────────────

  /** Manual correction on one lot: positive delta = in, negative = out. */
  async adjust(
    tx: LedgerTx,
    args: {
      clinicId: string;
      userId: string | null;
      lotId: string;
      delta: number;
      type: MovementType;
      reason: string;
      source?: MovementSource;
    },
  ): Promise<PharmacyLotEntity> {
    if (!Number.isInteger(args.delta) || args.delta === 0) throw new BadRequestException('Quantity must be a non-zero integer');
    const lot = await this.lockLot(tx, args.clinicId, args.lotId);
    this.assertLotInBranch(tx, lot);
    const source = args.source ?? { type: MovementSourceType.MANUAL };
    if (args.delta > 0) {
      return this.in(tx, {
        clinicId: args.clinicId,
        userId: args.userId,
        type: args.type,
        source,
        productId: lot.productId,
        lotId: lot.id,
        qty: args.delta,
        unitCost: Number(lot.purchasePrice) || 0,
        reason: args.reason,
      });
    }
    this.assertReason(args.type, args.reason);
    const qty = -args.delta;
    if (lot.quantity - lot.reservedQty < qty) {
      const product = await tx.manager.findOne(PharmacyProductEntity, { where: { id: lot.productId } });
      throw new InsufficientStockException(lot.productId, product?.name ?? null, qty, Math.max(0, lot.quantity - lot.reservedQty));
    }
    const before = lot.quantity;
    lot.quantity = before - qty;
    if (lot.quantity === 0 && lot.status === LotStatus.ACTIVE) lot.status = LotStatus.EXHAUSTED;
    const saved = await tx.manager.save(PharmacyLotEntity, lot);
    await this.writeMovement(tx, {
      clinicId: args.clinicId,
      lot: saved,
      type: args.type,
      qtyDelta: -qty,
      qtyBefore: before,
      unitCost: Number(lot.purchasePrice) || 0,
      unitPrice: null,
      source,
      userId: args.userId,
      reason: args.reason,
    });
    await this.refreshProductAggregate(tx, args.clinicId, lot.productId);
    return saved;
  }

  /**
   * Corrects lot data (batch, expiry, sticker PPA, status) with an audit row
   * (LOT_CORRECTION, qtyDelta 0) describing the before → after values.
   */
  async correctLot(
    tx: LedgerTx,
    args: {
      clinicId: string;
      userId: string | null;
      lotId: string;
      reason: string;
      changes: { batchNumber?: string; expiryDate?: string; ppaOnBox?: number; status?: LotStatus };
    },
  ): Promise<PharmacyLotEntity> {
    if (!(args.reason ?? '').trim()) throw new BadRequestException('A reason is required');
    const lot = await this.lockLot(tx, args.clinicId, args.lotId);
    this.assertLotInBranch(tx, lot);
    const diff: string[] = [];
    const { batchNumber, expiryDate, ppaOnBox, status } = args.changes;
    if (batchNumber !== undefined && batchNumber.trim() && batchNumber.trim() !== lot.batchNumber) {
      diff.push(`lot ${lot.batchNumber}→${batchNumber.trim()}`);
      lot.batchNumber = batchNumber.trim();
    }
    if (expiryDate !== undefined && expiryDate !== lot.expiryDate) {
      diff.push(`péremption ${lot.expiryDate ?? '∅'}→${expiryDate}`);
      lot.expiryDate = expiryDate;
    }
    if (ppaOnBox !== undefined && Number(ppaOnBox) !== Number(lot.ppaOnBox)) {
      diff.push(`PPA ${lot.ppaOnBox ?? '∅'}→${ppaOnBox}`);
      lot.ppaOnBox = ppaOnBox;
    }
    if (status !== undefined && status !== lot.status) {
      const next = status === LotStatus.ACTIVE && lot.quantity <= 0 ? LotStatus.EXHAUSTED : status;
      diff.push(`statut ${lot.status}→${next}`);
      lot.status = next;
    }
    if (!diff.length) return lot;

    const saved = await tx.manager.save(PharmacyLotEntity, lot);
    await this.writeMovement(tx, {
      clinicId: args.clinicId,
      lot: saved,
      type: MovementType.LOT_CORRECTION,
      qtyDelta: 0,
      qtyBefore: saved.quantity,
      unitCost: Number(saved.purchasePrice) || 0,
      unitPrice: null,
      source: { type: MovementSourceType.MANUAL },
      userId: args.userId,
      reason: `${args.reason.trim()} (${diff.join(', ')})`.slice(0, 255),
    });
    await this.refreshProductAggregate(tx, args.clinicId, saved.productId);
    return saved;
  }

  /**
   * Daily job: marks lots past their expiry date as EXPIRED (no quantity
   * change; a pharmacist decides on write-off / supplier return) and refreshes
   * the affected products. Returns the number of lots expired.
   */
  async expireLots(tx: LedgerTx, clinicId: string): Promise<number> {
    const rows = queryRows<{ product_id: string }>(await tx.manager.query(
      `UPDATE pharmacy_lot SET status = 'EXPIRED', updated_at = now()
        WHERE clinic_id = $1 AND deleted_at IS NULL
          AND status IN ('ACTIVE','EXHAUSTED') AND expiry_date < CURRENT_DATE
        RETURNING product_id`,
      [clinicId],
    ));
    for (const productId of new Set(rows.map((r) => r.product_id))) {
      await this.refreshProductAggregate(tx, clinicId, productId);
    }
    return rows.length;
  }

  /** Quarantine / release / mark expired. Does not change quantities. */
  async setLotStatus(tx: LedgerTx, clinicId: string, lotId: string, status: LotStatus): Promise<PharmacyLotEntity> {
    const lot = await this.lockLot(tx, clinicId, lotId);
    this.assertLotInBranch(tx, lot);
    if (status === LotStatus.ACTIVE && lot.quantity <= 0) lot.status = LotStatus.EXHAUSTED;
    else lot.status = status;
    const saved = await tx.manager.save(PharmacyLotEntity, lot);
    await this.refreshProductAggregate(tx, clinicId, lot.productId);
    return saved;
  }

  // ───────────────────────────────────────────────────────────────────────
  //  Product aggregate
  // ───────────────────────────────────────────────────────────────────────

  async refreshProductAggregate(tx: LedgerTx, clinicId: string, productId: string): Promise<PharmacyProductEntity> {
    const product = await tx.manager.findOne(PharmacyProductEntity, { where: { id: productId, clinicId } });
    if (!product) throw new NotFoundException('Product not found');

    const [agg] = await tx.manager.query(
      `SELECT
         COALESCE(SUM(quantity) FILTER (WHERE sellable), 0)::int      AS sellable_qty,
         COALESCE(SUM(reserved_qty) FILTER (WHERE sellable), 0)::int  AS reserved_qty,
         MIN(expiry_date) FILTER (WHERE sellable AND quantity > 0)    AS nearest_expiry,
         COALESCE(SUM(quantity) FILTER (WHERE expired), 0)::int       AS expired_qty
       FROM (
         SELECT quantity, reserved_qty, expiry_date,
                (status IN ('ACTIVE','EXHAUSTED') AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)) AS sellable,
                (status = 'EXPIRED' OR (expiry_date IS NOT NULL AND expiry_date < CURRENT_DATE)) AS expired
         FROM pharmacy_lot
         WHERE product_id = $1 AND clinic_id = $2 AND deleted_at IS NULL
       ) l`,
      [productId, clinicId],
    );

    await this.refreshBranchStock(tx, product);

    const previous = product.stockStatus;
    product.totalQuantity = Number(agg.sellable_qty);
    product.reservedQuantity = Number(agg.reserved_qty);
    product.nearestExpiry = agg.nearest_expiry ? toIsoDate(agg.nearest_expiry) : null;
    product.stockStatus = computeStockStatus(product, Number(agg.expired_qty));
    const saved = await tx.manager.save(PharmacyProductEntity, product);

    const crossedDown =
      previous !== saved.stockStatus &&
      (saved.stockStatus === ProductStockStatus.LOW_STOCK || saved.stockStatus === ProductStockStatus.OUT_OF_STOCK) &&
      previous !== ProductStockStatus.OUT_OF_STOCK;
    if (crossedDown) {
      tx.events.push({
        name: PHARMACY_STOCK_ALERT_EVENT,
        payload: {
          kind: saved.stockStatus === ProductStockStatus.OUT_OF_STOCK ? 'out' : 'low',
          clinicId,
          productId: saved.id,
          productName: saved.name,
          quantity: saved.totalQuantity,
          minStock: saved.minStock,
        },
      });
    }
    return saved;
  }

  /**
   * Per-branch quantities of one product (pharmacy_branch_stock), same rules as
   * the pharmacy-wide aggregate. Branches whose lots are all gone drop to zero.
   */
  private async refreshBranchStock(tx: LedgerTx, product: PharmacyProductEntity) {
    await tx.manager.query(
      `WITH agg AS (
         SELECT branch_id,
                COALESCE(SUM(quantity) FILTER (WHERE sellable), 0)::int     AS sellable_qty,
                COALESCE(SUM(reserved_qty) FILTER (WHERE sellable), 0)::int AS reserved_qty,
                MIN(expiry_date) FILTER (WHERE sellable AND quantity > 0)   AS nearest_expiry,
                COALESCE(SUM(quantity) FILTER (WHERE expired), 0)::int      AS expired_qty
           FROM (
             SELECT branch_id, quantity, reserved_qty, expiry_date,
                    (status IN ('ACTIVE','EXHAUSTED') AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)) AS sellable,
                    (status = 'EXPIRED' OR (expiry_date IS NOT NULL AND expiry_date < CURRENT_DATE)) AS expired
               FROM pharmacy_lot
              WHERE product_id = $1 AND clinic_id = $2 AND deleted_at IS NULL AND branch_id IS NOT NULL
           ) l
          GROUP BY branch_id
       ), all_branches AS (
         SELECT branch_id FROM agg
         UNION SELECT branch_id FROM pharmacy_branch_stock WHERE product_id = $1
       )
       INSERT INTO pharmacy_branch_stock (clinic_id, branch_id, product_id, total_quantity, reserved_quantity, nearest_expiry, stock_status, updated_at)
       SELECT $2, b.branch_id, $1,
              COALESCE(a.sellable_qty, 0), COALESCE(a.reserved_qty, 0), a.nearest_expiry,
              CASE
                WHEN $3 = 'DISCONTINUED' THEN 'DISCONTINUED'
                WHEN COALESCE(a.sellable_qty, 0) <= 0 AND COALESCE(a.expired_qty, 0) > 0 THEN 'EXPIRED'
                WHEN COALESCE(a.sellable_qty, 0) <= 0 THEN 'OUT_OF_STOCK'
                WHEN COALESCE(a.sellable_qty, 0) <= $4 THEN 'LOW_STOCK'
                ELSE 'IN_STOCK'
              END,
              now()
         FROM all_branches b LEFT JOIN agg a ON a.branch_id = b.branch_id
       ON CONFLICT (product_id, branch_id) DO UPDATE SET
         total_quantity = EXCLUDED.total_quantity,
         reserved_quantity = EXCLUDED.reserved_quantity,
         nearest_expiry = EXCLUDED.nearest_expiry,
         stock_status = EXCLUDED.stock_status,
         updated_at = now()`,
      [product.id, product.clinicId, product.status, product.minStock ?? 0],
    );
  }

  // ───────────────────────────────────────────────────────────────────────
  //  Internals
  // ───────────────────────────────────────────────────────────────────────

  /** A lot from another branch cannot be used in this branch's operations. */
  private assertLotInBranch(tx: LedgerTx, lot: PharmacyLotEntity) {
    if (tx.branchId && lot.branchId && lot.branchId !== tx.branchId) {
      throw new BadRequestException({ code: 'LOT_OTHER_BRANCH', message: `Lot ${lot.batchNumber} belongs to another branch` });
    }
  }

  /** Main (else oldest) branch of the pharmacy: default home of lots created without a branch. */
  private async mainBranchId(tx: LedgerTx, clinicId: string): Promise<string | null> {
    const [row] = await tx.manager.query(
      `SELECT id FROM clinic_branch WHERE clinic_id = $1 ORDER BY "isMainBranch" DESC, "createdAt" ASC LIMIT 1`,
      [clinicId],
    );
    return row?.id ?? null;
  }

  private async lockLot(tx: LedgerTx, clinicId: string, lotId: string): Promise<PharmacyLotEntity> {
    const lot = await tx.manager
      .getRepository(PharmacyLotEntity)
      .createQueryBuilder('l')
      .setLock('pessimistic_write')
      .where('l.id = :lotId AND l.clinic_id = :clinicId AND l.deleted_at IS NULL', { lotId, clinicId })
      .getOne();
    if (!lot) throw new NotFoundException('Lot not found');
    return lot;
  }

  private async findOrCreateLot(
    tx: LedgerTx,
    clinicId: string,
    productId: string,
    input: NewLotInput,
    unitCost: number,
  ): Promise<PharmacyLotEntity> {
    const batchNumber = (input.batchNumber ?? '').trim() || UNKNOWN_BATCH;
    const expiryDate = input.expiryDate || null;
    // Every lot belongs to a branch (branch scoping)
    input = { ...input, branchId: input.branchId ?? tx.branchId ?? (await this.mainBranchId(tx, clinicId)) };
    const qb = tx.manager
      .getRepository(PharmacyLotEntity)
      .createQueryBuilder('l')
      .setLock('pessimistic_write')
      .where('l.clinic_id = :clinicId AND l.product_id = :productId AND l.batch_number = :batchNumber', { clinicId, productId, batchNumber })
      .andWhere('l.deleted_at IS NULL');
    qb.andWhere(expiryDate ? 'l.expiry_date = :expiryDate' : 'l.expiry_date IS NULL', { expiryDate });
    qb.andWhere(input.branchId ? 'l.branch_id = :branchId' : 'l.branch_id IS NULL', { branchId: input.branchId });
    const existing = await qb.getOne();
    if (existing) {
      if (input.ppaOnBox !== undefined && input.ppaOnBox !== null) existing.ppaOnBox = input.ppaOnBox;
      return existing;
    }
    return tx.manager.create(PharmacyLotEntity, {
      clinicId,
      productId,
      branchId: input.branchId ?? null,
      batchNumber,
      expiryDate,
      quantity: 0,
      reservedQty: 0,
      purchasePrice: input.purchasePrice ?? unitCost,
      ppaOnBox: input.ppaOnBox ?? null,
      supplierId: input.supplierId ?? null,
      receiptId: input.receiptId ?? null,
      status: LotStatus.ACTIVE,
    });
  }

  private async writeMovement(
    tx: LedgerTx,
    m: {
      clinicId: string;
      lot: PharmacyLotEntity;
      type: MovementType;
      qtyDelta: number;
      qtyBefore: number;
      unitCost: number;
      unitPrice: number | null;
      source: MovementSource;
      userId: string | null;
      reason: string | null;
    },
  ) {
    await tx.manager.insert(PharmacyStockMovementEntity, {
      clinicId: m.clinicId,
      branchId: m.lot.branchId ?? null,
      productId: m.lot.productId,
      lotId: m.lot.id,
      type: m.type,
      qtyDelta: m.qtyDelta,
      qtyBefore: m.qtyBefore,
      qtyAfter: m.qtyBefore + m.qtyDelta,
      unitCost: m.unitCost,
      unitPrice: m.unitPrice,
      sourceType: m.source.type,
      sourceId: m.source.id ?? null,
      sourceNumber: m.source.number ?? null,
      userId: m.userId,
      reason: m.reason,
    });
  }

  /** A BLOCK_SALES inventory in progress refuses stock leaving in-scope products (plan step 14). */
  private async assertNotFrozen(tx: LedgerTx, clinicId: string, productIds: string[]) {
    const rows: Array<{ number: string; product_name: string }> = await tx.manager.query(
      `SELECT s.number, c.product_name FROM pharmacy_inventory_count c
         JOIN pharmacy_inventory_session s ON s.id = c.session_id
        WHERE s.clinic_id = $1 AND s.status IN ('COUNTING', 'REVIEW') AND s.freeze_mode = 'BLOCK_SALES'
          AND c.product_id = ANY($2::uuid[])
          AND ($3::uuid IS NULL OR s.branch_id IS NULL OR s.branch_id = $3)
        LIMIT 1`,
      [clinicId, productIds, tx.branchId ?? null],
    );
    if (rows.length) {
      throw new BadRequestException({
        code: 'INVENTORY_IN_PROGRESS',
        message: `Inventaire en cours (${rows[0]!.number}) : ${rows[0]!.product_name} ne peut pas sortir du stock`,
      });
    }
  }

  private async allowNegativeStock(tx: LedgerTx, clinicId: string): Promise<boolean> {
    const rows: Array<{ allow_negative_stock: boolean }> = await tx.manager.query(
      `SELECT allow_negative_stock FROM pharmacy_settings WHERE clinic_id = $1`,
      [clinicId],
    );
    return !!rows[0]?.allow_negative_stock;
  }

  private assertReason(type: MovementType, reason?: string | null) {
    if (REASON_REQUIRED.includes(type) && !(reason ?? '').trim()) {
      throw new BadRequestException(`A reason is required for ${type}`);
    }
  }

  private assertPositiveInt(qty: number) {
    if (!Number.isInteger(qty) || qty <= 0) throw new BadRequestException('Quantity must be a positive integer');
  }
}

// ── Pure helpers (unit-tested) ────────────────────────────────────────────

/** Takes lots already sorted FEFO and returns how much to take from each. */
export function planFefo<T extends { quantity: number; reservedQty: number }>(
  lots: T[],
  qty: number,
): Array<{ lot: T; qty: number }> {
  const picks: Array<{ lot: T; qty: number }> = [];
  let remaining = qty;
  for (const lot of lots) {
    if (remaining <= 0) break;
    const available = lot.quantity - lot.reservedQty;
    if (available <= 0) continue;
    const take = Math.min(available, remaining);
    picks.push({ lot, qty: take });
    remaining -= take;
  }
  return picks;
}

export function computeStockStatus(
  product: Pick<PharmacyProductEntity, 'status' | 'totalQuantity' | 'minStock'>,
  expiredQty: number,
): ProductStockStatus {
  if (product.status === ProductStatus.DISCONTINUED) return ProductStockStatus.DISCONTINUED;
  if (product.totalQuantity <= 0) return expiredQty > 0 ? ProductStockStatus.EXPIRED : ProductStockStatus.OUT_OF_STOCK;
  if (product.totalQuantity <= product.minStock) return ProductStockStatus.LOW_STOCK;
  return ProductStockStatus.IN_STOCK;
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function toIsoDate(value: unknown): string {
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  }
  return String(value).slice(0, 10);
}
