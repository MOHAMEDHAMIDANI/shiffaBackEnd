import { Injectable, Logger } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { PharmacyProductEntity, PriceMode, ProductFamily } from '../products/entity/pharmacy-product.entity';
import { ProductsService } from '../products/products.service';
import { StockLedgerService } from '../stock/stock-ledger.service';
import { MovementSourceType, MovementType } from '../stock/entity/pharmacy-stock-movement.entity';

interface LegacyRow {
  id: string;
  branch_id: string | null;
  medication_id: string | null;
  custom_name: string | null;
  dosage: string | null;
  quantity: number;
  unit: string | null;
  expiry_date: string | null;
  threshold: number;
  batch_number: string | null;
  unit_cost: string | null;
}

/**
 * Moves a pharmacy's existing Shiffa stock (`clinic_medication_stock`, one row
 * per batch) into product cards + lots (XpertPharm plan step 17 §D).
 *
 * Idempotent: each migrated row writes an OPENING_BALANCE movement with
 * source LEGACY_MIGRATION + the legacy row id; rows already migrated are skipped.
 * The legacy rows are left untouched (clinic pages and old search keep working).
 */
@Injectable()
export class LegacyStockMigrationService {
  private readonly logger = new Logger(LegacyStockMigrationService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly products: ProductsService,
    private readonly ledger: StockLedgerService,
  ) {}

  async status(clinicId: string) {
    const [row] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM pharmacy_stock_movement m
                 WHERE m.source_type = 'LEGACY_MIGRATION' AND m.source_id = s.id)
              )::int AS migrated,
              COUNT(*) FILTER (WHERE s.quantity <= 0)::int AS empty
         FROM clinic_medication_stock s
        WHERE s.clinic_id = $1`,
      [clinicId],
    );
    const total = Number(row.total);
    const migrated = Number(row.migrated);
    const empty = Number(row.empty);
    return { total, migrated, empty, pending: Math.max(0, total - migrated - empty) };
  }

  async migrate(ctx: PharmacyContext) {
    const rows: LegacyRow[] = await this.dataSource.query(
      `SELECT s.id, s.branch_id, s.medication_id, s."customMedicationName" AS custom_name, s.dosage,
              s.quantity, s.unit, s."expiryDate" AS expiry_date, s.threshold,
              s."batchNumber" AS batch_number, s."unitCost" AS unit_cost
         FROM clinic_medication_stock s
        WHERE s.clinic_id = $1
          AND NOT EXISTS (SELECT 1 FROM pharmacy_stock_movement m
                           WHERE m.source_type = 'LEGACY_MIGRATION' AND m.source_id = s.id)
        ORDER BY s.medication_id NULLS LAST, s."customMedicationName"`,
      [ctx.clinicId],
    );

    let productsCreated = 0;
    let lotsCreated = 0;
    const errors: Array<{ legacyId: string; message: string }> = [];
    const productCache = new Map<string, string>();

    for (const row of rows) {
      try {
        const key = row.medication_id ? `m:${row.medication_id}` : `n:${(row.custom_name ?? '').trim().toLowerCase()}`;
        let productId = productCache.get(key);
        if (!productId) {
          const found = await this.findProduct(ctx.clinicId, row);
          if (found) productId = found.id;
          else {
            const created = await this.products.create(ctx, row.medication_id
              ? { medicationId: row.medication_id, minStock: Math.max(0, row.threshold || 0) }
              : {
                  name: [row.custom_name, row.dosage].filter(Boolean).join(' ').trim() || 'Produit importé',
                  dosage: row.dosage ?? undefined,
                  family: ProductFamily.AUTRE,
                  priceMode: PriceMode.MANUAL,
                  minStock: Math.max(0, row.threshold || 0),
                  purchasePriceHT: row.unit_cost ? Number(row.unit_cost) : undefined,
                });
            productId = created.id;
            productsCreated++;
          }
          productCache.set(key, productId);
        }

        if (Number(row.quantity) > 0) {
          await this.ledger.transaction((tx) =>
            this.ledger.in(tx, {
              clinicId: ctx.clinicId,
              userId: ctx.userId,
              type: MovementType.OPENING_BALANCE,
              source: { type: MovementSourceType.LEGACY_MIGRATION, id: row.id },
              productId: productId!,
              qty: Number(row.quantity),
              unitCost: row.unit_cost ? Number(row.unit_cost) : 0,
              newLot: {
                batchNumber: row.batch_number,
                expiryDate: row.expiry_date ? String(row.expiry_date).slice(0, 10) : null,
                purchasePrice: row.unit_cost ? Number(row.unit_cost) : 0,
                branchId: row.branch_id,
              },
              reason: 'Migration du stock Shiffa existant',
            }),
          ctx.branchId,);
          lotsCreated++;
        }
      } catch (err: any) {
        this.logger.warn(`Legacy stock row ${row.id} not migrated: ${err.message}`);
        errors.push({ legacyId: row.id, message: err?.response?.message ?? err.message });
      }
    }

    return { processed: rows.length, productsCreated, lotsCreated, errors, status: await this.status(ctx.clinicId) };
  }

  private async findProduct(clinicId: string, row: LegacyRow): Promise<PharmacyProductEntity | null> {
    const repo = this.dataSource.getRepository(PharmacyProductEntity);
    if (row.medication_id) {
      return repo.findOne({ where: { clinicId, medicationId: row.medication_id, branchId: IsNull() } });
    }
    const name = (row.custom_name ?? '').trim();
    if (!name) return null;
    return repo
      .createQueryBuilder('p')
      .where('p.clinic_id = :clinicId AND p.deleted_at IS NULL AND p.medication_id IS NULL', { clinicId })
      .andWhere('(lower(p.name) = lower(:name) OR lower(p.name) = lower(:full))', {
        name,
        full: [name, row.dosage].filter(Boolean).join(' '),
      })
      .getOne();
  }
}
