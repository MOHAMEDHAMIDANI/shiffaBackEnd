import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Platform admin portal:
 *  - subscription_payment: renewal requests (PENDING) and recorded payments
 *  - clinic_applications: review metadata + links to the owner/facility created on approval
 */
export class AdminPortal1791400000001 implements MigrationInterface {
  name = 'AdminPortal1791400000001';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS subscription_payment (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        clinic_id uuid NOT NULL REFERENCES clinic(id) ON DELETE CASCADE,
        plan_id uuid NULL REFERENCES subscription_plan(id) ON DELETE SET NULL,
        months int NOT NULL DEFAULT 12,
        amount_dzd numeric(12,2) NOT NULL DEFAULT 0,
        method varchar(20) NOT NULL DEFAULT 'BANK_TRANSFER',
        reference varchar(120) NULL,
        receipt_url text NULL,
        status varchar(12) NOT NULL DEFAULT 'PENDING',
        period_start timestamptz NULL,
        period_end timestamptz NULL,
        requested_by_id uuid NULL,
        confirmed_by_id uuid NULL,
        confirmed_at timestamptz NULL,
        rejection_reason text NULL,
        notes text NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_sub_payment_clinic_status ON subscription_payment (clinic_id, status)`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_sub_payment_status_created ON subscription_payment (status, created_at)`,
    );
    // One open renewal request per facility
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_sub_payment_one_pending ON subscription_payment (clinic_id) WHERE status = 'PENDING'`,
    );

    await q.query(`
      ALTER TABLE "clinic_applications"
        ADD COLUMN IF NOT EXISTS "reviewedById" uuid NULL,
        ADD COLUMN IF NOT EXISTS "reviewedAt" timestamptz NULL,
        ADD COLUMN IF NOT EXISTS "rejectionReason" text NULL,
        ADD COLUMN IF NOT EXISTS "createdOwnerId" uuid NULL,
        ADD COLUMN IF NOT EXISTS "createdClinicId" uuid NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "clinic_applications"
        DROP COLUMN IF EXISTS "createdClinicId",
        DROP COLUMN IF EXISTS "createdOwnerId",
        DROP COLUMN IF EXISTS "rejectionReason",
        DROP COLUMN IF EXISTS "reviewedAt",
        DROP COLUMN IF EXISTS "reviewedById"`);
    await q.query(`DROP TABLE IF EXISTS subscription_payment`);
  }
}
