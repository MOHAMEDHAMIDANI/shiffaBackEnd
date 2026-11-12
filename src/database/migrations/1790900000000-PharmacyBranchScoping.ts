import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pharmacy branch scoping: each branch has its own stock, registers, sales,
 * counts and requests. Product cards and prices stay shared by the pharmacy.
 *
 *  - pharmacy_branch_stock: per (product, branch) quantities and status,
 *    maintained by StockLedgerService next to the pharmacy-wide totals.
 *  - branch_id on pharmacy_dispense and pharmacy_inventory_session.
 *  - existing rows without a branch are assigned to the pharmacy's main branch.
 */
export class PharmacyBranchScoping1790900000000 implements MigrationInterface {
  name = 'PharmacyBranchScoping1790900000000';

  private readonly backfillTables = [
    'pharmacy_lot',
    'pharmacy_stock_movement',
    'pharmacy_sale',
    'pharmacy_cash_register',
    'pharmacy_goods_receipt',
    'pharmacy_purchase_order',
    'pharmacy_rx_request',
    'pharmacy_delivery',
    'pharmacy_dispense',
    'pharmacy_inventory_session',
  ];

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE pharmacy_dispense ADD COLUMN IF NOT EXISTS branch_id uuid NULL`);
    await q.query(`ALTER TABLE pharmacy_inventory_session ADD COLUMN IF NOT EXISTS branch_id uuid NULL`);

    // Main branch of every facility (main first, then the oldest)
    await q.query(`
      CREATE TEMP TABLE _main_branch ON COMMIT DROP AS
      SELECT DISTINCT ON (b.clinic_id) b.clinic_id, b.id AS branch_id
        FROM clinic_branch b
       ORDER BY b.clinic_id, b."isMainBranch" DESC, b."createdAt" ASC`);
    for (const t of this.backfillTables) {
      await q.query(`
        UPDATE ${t} t SET branch_id = m.branch_id
          FROM _main_branch m
         WHERE t.clinic_id = m.clinic_id AND t.branch_id IS NULL`);
      await q.query(`CREATE INDEX IF NOT EXISTS "IDX_${t}_branch" ON ${t} (clinic_id, branch_id)`);
    }

    await q.query(`
      CREATE TABLE IF NOT EXISTS pharmacy_branch_stock (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        clinic_id uuid NOT NULL,
        branch_id uuid NOT NULL,
        product_id uuid NOT NULL REFERENCES pharmacy_product(id) ON DELETE CASCADE,
        total_quantity int NOT NULL DEFAULT 0,
        reserved_quantity int NOT NULL DEFAULT 0,
        nearest_expiry date NULL,
        stock_status varchar(20) NOT NULL DEFAULT 'OUT_OF_STOCK',
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_pharmacy_branch_stock" UNIQUE (product_id, branch_id)
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_branch_stock_branch" ON pharmacy_branch_stock (clinic_id, branch_id, stock_status)`);

    // Initial figures from the lots (same rules as StockLedgerService.refreshProductAggregate)
    await q.query(`
      INSERT INTO pharmacy_branch_stock (clinic_id, branch_id, product_id, total_quantity, reserved_quantity, nearest_expiry, stock_status)
      SELECT a.clinic_id, a.branch_id, a.product_id, a.sellable_qty, a.reserved_qty, a.nearest_expiry,
             CASE
               WHEN p.status = 'DISCONTINUED' THEN 'DISCONTINUED'
               WHEN a.sellable_qty <= 0 AND a.expired_qty > 0 THEN 'EXPIRED'
               WHEN a.sellable_qty <= 0 THEN 'OUT_OF_STOCK'
               WHEN a.sellable_qty <= p.min_stock THEN 'LOW_STOCK'
               ELSE 'IN_STOCK'
             END
        FROM (
          SELECT l.clinic_id, l.branch_id, l.product_id,
                 COALESCE(SUM(l.quantity) FILTER (WHERE sellable), 0)::int AS sellable_qty,
                 COALESCE(SUM(l.reserved_qty) FILTER (WHERE sellable), 0)::int AS reserved_qty,
                 MIN(l.expiry_date) FILTER (WHERE sellable AND l.quantity > 0) AS nearest_expiry,
                 COALESCE(SUM(l.quantity) FILTER (WHERE expired), 0)::int AS expired_qty
            FROM (
              SELECT *, (status IN ('ACTIVE','EXHAUSTED') AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)) AS sellable,
                        (status = 'EXPIRED' OR (expiry_date IS NOT NULL AND expiry_date < CURRENT_DATE)) AS expired
                FROM pharmacy_lot WHERE deleted_at IS NULL AND branch_id IS NOT NULL
            ) l
           GROUP BY l.clinic_id, l.branch_id, l.product_id
        ) a
        JOIN pharmacy_product p ON p.id = a.product_id
      ON CONFLICT (product_id, branch_id) DO NOTHING`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS pharmacy_branch_stock`);
    await q.query(`ALTER TABLE pharmacy_inventory_session DROP COLUMN IF EXISTS branch_id`);
    await q.query(`ALTER TABLE pharmacy_dispense DROP COLUMN IF EXISTS branch_id`);
    // Backfilled branch ids are kept (they are correct for single-branch pharmacies).
  }
}
