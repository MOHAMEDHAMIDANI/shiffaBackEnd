import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * One billing path:
 * - the tariff list is the facility's list of acts: each act may belong to a specialty, and an
 *   act a doctor needed and created from a consultation is PROPOSED until a billing manager confirms it;
 * - payments can be cancelled (kept, marked CANCELLED, with who/why), remember the cash
 *   handed over (for the change on the receipt) and a client key so a resent request never pays twice.
 */
export class BillingActs1791800000004 implements MigrationInterface {
  name = 'BillingActs1791800000004';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE billing_price_list ADD COLUMN IF NOT EXISTS specialty varchar(60) NULL`);
    await q.query(`ALTER TABLE billing_price_list ADD COLUMN IF NOT EXISTS status varchar(12) NOT NULL DEFAULT 'ACTIVE'`);
    await q.query(`ALTER TABLE billing_price_list ADD COLUMN IF NOT EXISTS proposed_by_id uuid NULL`);

    // payment status enum: the type name is whatever TypeORM created for the column
    const [col] = await q.query(
      `SELECT udt_name FROM information_schema.columns WHERE table_name = 'billing_payment' AND column_name = 'status'`,
    );
    if (col?.udt_name) await q.query(`ALTER TYPE "${col.udt_name}" ADD VALUE IF NOT EXISTS 'CANCELLED'`);

    await q.query(`ALTER TABLE billing_payment ADD COLUMN IF NOT EXISTS cash_received decimal(10,2) NULL`);
    await q.query(`ALTER TABLE billing_payment ADD COLUMN IF NOT EXISTS client_key varchar(80) NULL`);
    await q.query(`ALTER TABLE billing_payment ADD COLUMN IF NOT EXISTS cancelled_at timestamptz NULL`);
    await q.query(`ALTER TABLE billing_payment ADD COLUMN IF NOT EXISTS cancelled_by_id uuid NULL`);
    await q.query(`ALTER TABLE billing_payment ADD COLUMN IF NOT EXISTS cancel_reason varchar(300) NULL`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_billing_payment_client_key ON billing_payment (invoice_id, client_key) WHERE client_key IS NOT NULL`,
    );
    await q.query(`CREATE INDEX IF NOT EXISTS idx_billing_payment_paid_at ON billing_payment (paid_at)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS idx_billing_payment_paid_at`);
    await q.query(`DROP INDEX IF EXISTS uq_billing_payment_client_key`);
    for (const c of ['cancel_reason', 'cancelled_by_id', 'cancelled_at', 'client_key', 'cash_received']) {
      await q.query(`ALTER TABLE billing_payment DROP COLUMN IF EXISTS ${c}`);
    }
    // (an enum value cannot be dropped in PostgreSQL: CANCELLED stays, unused)
    for (const c of ['proposed_by_id', 'status', 'specialty']) {
      await q.query(`ALTER TABLE billing_price_list DROP COLUMN IF EXISTS ${c}`);
    }
  }
}
