import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RIS v2 phase 5: radiology billing at check-in.
 *  - billing_convention: third-party payers of a center (CNAS, CASNOS,
 *    companies, mutuals) with coverage % and an optional cap per exam
 *  - billing_invoice.convention_id: who owes the covered part (the covered
 *    amount is the existing insurance_coverage column; total = patient part)
 */
export class RadiologyBilling1791100000008 implements MigrationInterface {
  name = 'RadiologyBilling1791100000008';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "billing_convention" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "name" varchar(150) NOT NULL,
        "type" varchar(20) NOT NULL DEFAULT 'OTHER',
        "coverage_pct" numeric(5,2) NOT NULL DEFAULT 0,
        "cap_per_exam" numeric(12,2),
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_billing_convention" PRIMARY KEY ("id"),
        CONSTRAINT "FK_billing_convention_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_billing_convention_pct" CHECK ("coverage_pct" >= 0 AND "coverage_pct" <= 100)
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_billing_convention_clinic" ON "billing_convention" ("clinic_id")`);
    await q.query(`ALTER TABLE "billing_invoice" ADD COLUMN IF NOT EXISTS "convention_id" uuid`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_billing_invoice_convention" ON "billing_invoice" ("convention_id") WHERE "convention_id" IS NOT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_billing_invoice_convention"`);
    await q.query(`ALTER TABLE "billing_invoice" DROP COLUMN IF EXISTS "convention_id"`);
    await q.query(`DROP TABLE IF EXISTS "billing_convention"`);
  }
}
