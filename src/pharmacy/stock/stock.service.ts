import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { buildExport } from '../common/export.util';
import { PharmacySettingsService } from '../settings/pharmacy-settings.service';
import { PharmacyLotEntity } from '../products/entity/pharmacy-lot.entity';
import { PharmacyProductEntity } from '../products/entity/pharmacy-product.entity';
import { StockLedgerService } from './stock-ledger.service';
import { MovementSourceType, MovementType } from './entity/pharmacy-stock-movement.entity';
import { MovementQueryDto, StockAddDto, StockAdjustmentDto, StockTransferDto } from './dto/stock.dto';

const OUT_ADJUSTMENTS = new Set<string>([
  MovementType.ADJUSTMENT_OUT,
  MovementType.BREAKAGE,
  MovementType.WRITE_OFF_EXPIRED,
]);

@Injectable()
export class StockService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly ledger: StockLedgerService,
    private readonly settings: PharmacySettingsService,
  ) {}

  /** KPI header of the Stock page. */
  async summary(clinicId: string, branchId: string | null = null) {
    const settings = await this.settings.get(clinicId);
    // With a branch: quantities/status of that branch (pharmacy_branch_stock), products without stock there count as out
    const [p] = await this.dataSource.query(
      `SELECT
         COUNT(*) FILTER (WHERE pr.status <> 'DISCONTINUED')::int                          AS products,
         COUNT(*) FILTER (WHERE x.stock_status = 'LOW_STOCK')::int                         AS low,
         COUNT(*) FILTER (WHERE x.stock_status = 'OUT_OF_STOCK' AND pr.status = 'ACTIVE')::int AS out,
         COALESCE(SUM(x.qty * pr.average_cost) FILTER (WHERE x.qty > 0), 0)::numeric(14,2) AS value_cost,
         COALESCE(SUM(x.qty * pr.sale_price) FILTER (WHERE x.qty > 0), 0)::numeric(14,2)   AS value_sale
       FROM pharmacy_product pr
       LEFT JOIN pharmacy_branch_stock bs ON bs.product_id = pr.id AND bs.branch_id = $2::uuid
       CROSS JOIN LATERAL (SELECT
           CASE WHEN $2::uuid IS NULL THEN pr.total_quantity ELSE COALESCE(bs.total_quantity, 0) END AS qty,
           CASE WHEN $2::uuid IS NULL THEN pr.stock_status ELSE COALESCE(bs.stock_status, 'OUT_OF_STOCK') END AS stock_status) x
       WHERE pr.clinic_id = $1 AND pr.deleted_at IS NULL`,
      [clinicId, branchId],
    );
    const [l] = await this.dataSource.query(
      `SELECT
         COUNT(*) FILTER (WHERE expiry_date < CURRENT_DATE)::int AS expired,
         COUNT(*) FILTER (WHERE expiry_date >= CURRENT_DATE AND expiry_date <= CURRENT_DATE + 30)::int AS exp30,
         COUNT(*) FILTER (WHERE expiry_date >= CURRENT_DATE AND expiry_date <= CURRENT_DATE + 90)::int AS exp90,
         COUNT(*) FILTER (WHERE expiry_date >= CURRENT_DATE AND expiry_date <= CURRENT_DATE + $2::int)::int AS exp_alert,
         COUNT(*) FILTER (WHERE status = 'QUARANTINE')::int AS quarantine,
         COALESCE(SUM(quantity * purchase_price) FILTER (WHERE expiry_date < CURRENT_DATE), 0)::numeric(14,2) AS expired_value
       FROM pharmacy_lot
       WHERE clinic_id = $1 AND deleted_at IS NULL AND quantity > 0 AND ($3::uuid IS NULL OR branch_id = $3)`,
      [clinicId, settings.expiryAlertDays, branchId],
    );
    return {
      products: Number(p.products),
      lowStock: Number(p.low),
      outOfStock: Number(p.out),
      stockValueCost: Number(p.value_cost),
      stockValueSale: Number(p.value_sale),
      expiredLots: Number(l.expired),
      expiring30: Number(l.exp30),
      expiring90: Number(l.exp90),
      expiringAlert: Number(l.exp_alert),
      expiryAlertDays: settings.expiryAlertDays,
      quarantineLots: Number(l.quarantine),
      expiredValue: Number(l.expired_value),
    };
  }

  /** Short lists for the dashboard / stock alerts panel. */
  async alerts(clinicId: string, limit = 10, branchId: string | null = null) {
    const settings = await this.settings.get(clinicId);
    const [low, expiring] = await Promise.all([
      this.dataSource.query(
        `SELECT * FROM (
           SELECT pr.id, pr.name, pr.dci, pr.min_stock AS "minStock",
                  CASE WHEN $3::uuid IS NULL THEN pr.total_quantity ELSE COALESCE(bs.total_quantity, 0) END AS "totalQuantity",
                  CASE WHEN $3::uuid IS NULL THEN pr.stock_status ELSE COALESCE(bs.stock_status, 'OUT_OF_STOCK') END AS "stockStatus"
             FROM pharmacy_product pr
             LEFT JOIN pharmacy_branch_stock bs ON bs.product_id = pr.id AND bs.branch_id = $3::uuid
            WHERE pr.clinic_id = $1 AND pr.deleted_at IS NULL AND pr.status = 'ACTIVE'
         ) x
          WHERE x."stockStatus" IN ('LOW_STOCK','OUT_OF_STOCK')
          ORDER BY (x."stockStatus" = 'OUT_OF_STOCK') DESC, x."totalQuantity" ASC, x.name
          LIMIT $2`,
        [clinicId, limit, branchId],
      ),
      this.dataSource.query(
        `SELECT l.id AS "lotId", l.batch_number AS "batchNumber", l.expiry_date AS "expiryDate",
                l.quantity, p.id AS "productId", p.name
           FROM pharmacy_lot l JOIN pharmacy_product p ON p.id = l.product_id
          WHERE l.clinic_id = $1 AND l.deleted_at IS NULL AND l.quantity > 0
            AND l.expiry_date IS NOT NULL AND l.expiry_date <= CURRENT_DATE + $2::int
            AND ($4::uuid IS NULL OR l.branch_id = $4)
          ORDER BY l.expiry_date ASC
          LIMIT $3`,
        [clinicId, settings.expiryAlertDays, limit, branchId],
      ),
    ]);
    return {
      lowStock: low.map((r: any) => ({ ...r, totalQuantity: Number(r.totalQuantity), minStock: Number(r.minStock) })),
      expiring: expiring.map((r: any) => ({ ...r, expiryDate: toDate(r.expiryDate), quantity: Number(r.quantity) })),
    };
  }

  async movements(clinicId: string, q: MovementQueryDto, branchId: string | null = null) {
    const where: string[] = ['m.clinic_id = $1'];
    const params: unknown[] = [clinicId];
    const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
    if (branchId) add('m.branch_id = ?', branchId);
    if (q.productId) add('m.product_id = ?', q.productId);
    if (q.lotId) add('m.lot_id = ?', q.lotId);
    if (q.type) add('m.type = ?', q.type);
    if (q.sourceType) add('m.source_type = ?', q.sourceType);
    if (q.userId) add('m.user_id = ?', q.userId);
    if (q.from) add('m.created_at >= ?::date', q.from);
    if (q.to) add(`m.created_at < (?::date + 1)`, q.to);

    const base = `FROM pharmacy_stock_movement m
                  JOIN pharmacy_product p ON p.id = m.product_id
                  JOIN pharmacy_lot l ON l.id = m.lot_id
                  LEFT JOIN "user" u ON u.id = m.user_id
                  WHERE ${where.join(' AND ')}`;
    const select = `SELECT m.id, m.type, m.qty_delta AS "qtyDelta", m.qty_before AS "qtyBefore", m.qty_after AS "qtyAfter",
                           m.unit_cost AS "unitCost", m.unit_price AS "unitPrice", m.source_type AS "sourceType",
                           m.source_id AS "sourceId", m.source_number AS "sourceNumber", m.reason, m.created_at AS "createdAt",
                           p.id AS "productId", p.name AS "productName", l.id AS "lotId", l.batch_number AS "batchNumber",
                           l.expiry_date AS "expiryDate", m.user_id AS "userId",
                           NULLIF(TRIM(CONCAT(u."firstName", ' ', u."lastName")), '') AS "userName"
                    ${base} ORDER BY m.created_at DESC, m.id DESC`;

    if (q.format) {
      const rows = await this.dataSource.query(`${select} LIMIT 50000`, params);
      return buildExport(
        rows,
        [
          { header: 'Date', value: (r: any) => new Date(r.createdAt).toISOString().replace('T', ' ').slice(0, 16) },
          { header: 'Produit', value: (r: any) => r.productName },
          { header: 'Lot', value: (r: any) => r.batchNumber },
          { header: 'Péremption', value: (r: any) => toDate(r.expiryDate) },
          { header: 'Type', value: (r: any) => r.type },
          { header: 'Quantité', value: (r: any) => r.qtyDelta },
          { header: 'Avant', value: (r: any) => r.qtyBefore },
          { header: 'Après', value: (r: any) => r.qtyAfter },
          { header: 'Coût unitaire', value: (r: any) => Number(r.unitCost) },
          { header: 'Document', value: (r: any) => r.sourceNumber ?? r.sourceType },
          { header: 'Utilisateur', value: (r: any) => r.userName },
          { header: 'Motif', value: (r: any) => r.reason },
        ],
        `mouvements-stock-${new Date().toISOString().slice(0, 10)}`,
        q.format,
      );
    }

    const page = q.page ?? 1;
    const limit = q.limit ?? 50;
    const [{ total }] = await this.dataSource.query(`SELECT COUNT(*)::int AS total ${base}`, params);
    const items = await this.dataSource.query(`${select} LIMIT ${limit} OFFSET ${(page - 1) * limit}`, params);
    return {
      items: items.map((r: any) => ({
        ...r,
        unitCost: Number(r.unitCost),
        unitPrice: r.unitPrice === null ? null : Number(r.unitPrice),
        expiryDate: toDate(r.expiryDate),
      })),
      total: Number(total),
      page,
      limit,
    };
  }

  async adjust(ctx: PharmacyContext, dto: StockAdjustmentDto) {
    const delta = OUT_ADJUSTMENTS.has(dto.type) ? -dto.qty : dto.qty;
    return this.ledger.transaction((tx) =>
      this.ledger.adjust(tx, {
        clinicId: ctx.clinicId,
        userId: ctx.userId,
        lotId: dto.lotId,
        delta,
        type: dto.type as MovementType,
        reason: dto.reason,
      }),
    ctx.branchId,);
  }

  /**
   * Stock already in the pharmacy, entered without a supplier order (first
   * setup, or boxes found later): a new lot (batch, expiry) booked as
   * OPENING_BALANCE in the ledger. Unit cost defaults to the product cost.
   */
  async addStock(ctx: PharmacyContext, dto: StockAddDto) {
    return this.ledger.transaction(async (tx) => {
      const product = await tx.manager.findOne(PharmacyProductEntity, { where: { id: dto.productId, clinicId: ctx.clinicId } });
      if (!product) throw new BadRequestException('Product not found');
      const unitCost =
        dto.purchasePrice ?? (Number(product.averageCost) || Number(product.purchasePriceHT) || 0);
      return this.ledger.in(tx, {
        clinicId: ctx.clinicId,
        userId: ctx.userId,
        type: MovementType.OPENING_BALANCE,
        source: { type: MovementSourceType.MANUAL },
        productId: product.id,
        qty: dto.qty,
        unitCost,
        newLot: {
          batchNumber: dto.batchNumber?.trim() || null,
          expiryDate: dto.expiryDate || null,
          purchasePrice: unitCost,
          ppaOnBox: dto.ppaOnBox ?? null,
          branchId: ctx.branchId ?? null,
        },
        reason: dto.reason?.trim() || null,
      });
    }, ctx.branchId);
  }

  /** Moves units of a lot to another branch (TRANSFER_OUT + TRANSFER_IN). */
  async transfer(ctx: PharmacyContext, dto: StockTransferDto) {
    const [branch] = await this.dataSource.query(
      `SELECT id FROM clinic_branch WHERE id = $1 AND clinic_id = $2`,
      [dto.toBranchId, ctx.clinicId],
    );
    if (!branch) throw new BadRequestException('Target branch does not belong to this pharmacy');

    return this.ledger.transaction(async (tx) => {
      const lot = await tx.manager.findOne(PharmacyLotEntity, { where: { id: dto.lotId, clinicId: ctx.clinicId } });
      if (!lot) throw new BadRequestException('Lot not found');
      if (lot.branchId === dto.toBranchId) throw new BadRequestException('The lot is already in this branch');
      const source = { type: MovementSourceType.TRANSFER };
      await this.ledger.out(tx, {
        clinicId: ctx.clinicId,
        userId: ctx.userId,
        type: MovementType.TRANSFER_OUT,
        source,
        lines: [{ productId: lot.productId, lotId: lot.id, qty: dto.qty }],
        reason: dto.reason ?? null,
        allowNegative: false,
      });
      return this.ledger.in(tx, {
        clinicId: ctx.clinicId,
        userId: ctx.userId,
        type: MovementType.TRANSFER_IN,
        source,
        productId: lot.productId,
        qty: dto.qty,
        unitCost: Number(lot.purchasePrice) || 0,
        newLot: {
          batchNumber: lot.batchNumber,
          expiryDate: lot.expiryDate,
          ppaOnBox: lot.ppaOnBox,
          supplierId: lot.supplierId,
          purchasePrice: Number(lot.purchasePrice) || 0,
          branchId: dto.toBranchId,
        },
        reason: dto.reason ?? null,
      });
    }, ctx.branchId);
  }
}

function toDate(v: unknown): string | null {
  if (!v) return null;
  if (v instanceof Date) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return String(v).slice(0, 10);
}
