import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * XpertPharm plan S6 — step 12: Chifa / CNAS tiers payant.
 * Insurers (seeded), insured patients, bordereaux and their lines, and the
 * Chifa columns on sales. Rates are defaults to be confirmed per agreement.
 */
export class CreatePharmacyChifa1790700000000 implements MigrationInterface {
  name = 'CreatePharmacyChifa1790700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_insurance_organism" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "code" character varying(30) NOT NULL,
        "name" character varying(150) NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        "submission_period" character varying(10) NOT NULL DEFAULT 'MONTHLY',
        "default_rate" integer NOT NULL DEFAULT 80,
        CONSTRAINT "PK_pharmacy_insurance_organism" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_insurance_organism_code" UNIQUE ("code")
      )
    `);
    await q.query(`
      INSERT INTO "pharmacy_insurance_organism" ("code", "name", "submission_period", "default_rate") VALUES
        ('CNAS', 'CNAS — Caisse nationale des assurances sociales des travailleurs salariés', 'MONTHLY', 80),
        ('CASNOS', 'CASNOS — Caisse nationale de sécurité sociale des non-salariés', 'MONTHLY', 80),
        ('MDN', 'Ministère de la Défense nationale (militaires)', 'MONTHLY', 100),
        ('MUTUELLE', 'Mutuelle / assurance complémentaire', 'MONTHLY', 80)
      ON CONFLICT ("code") DO NOTHING
    `);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_patient_insurance" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "patient_id" uuid,
        "beneficiary_name" character varying(150) NOT NULL,
        "beneficiary_type" character varying(12) NOT NULL DEFAULT 'ASSURE',
        "insured_name" character varying(150),
        "organism_id" uuid NOT NULL,
        "insured_number" character varying(30) NOT NULL,
        "card_number" character varying(30),
        "default_rate" integer NOT NULL DEFAULT 80,
        "is_chronic" boolean NOT NULL DEFAULT false,
        "chronic_conditions" text[] NOT NULL DEFAULT '{}',
        "valid_until" date,
        "phone" character varying(30),
        "notes" character varying(255),
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_patient_insurance" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_patient_insurance_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_patient_insurance_organism" FOREIGN KEY ("organism_id") REFERENCES "pharmacy_insurance_organism" ("id"),
        CONSTRAINT "CHK_pharmacy_patient_insurance_rate" CHECK ("default_rate" BETWEEN 0 AND 100)
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_patient_insurance_number" ON "pharmacy_patient_insurance" ("clinic_id", "insured_number")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_chifa_claim" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "number" character varying(40) NOT NULL,
        "organism_id" uuid NOT NULL,
        "period_start" date NOT NULL,
        "period_end" date NOT NULL,
        "status" character varying(15) NOT NULL DEFAULT 'DRAFT',
        "line_count" integer NOT NULL DEFAULT 0,
        "total_claimed" numeric(14,2) NOT NULL DEFAULT 0,
        "total_paid" numeric(14,2) NOT NULL DEFAULT 0,
        "total_rejected" numeric(14,2) NOT NULL DEFAULT 0,
        "submitted_at" TIMESTAMP WITH TIME ZONE,
        "paid_at" date,
        "payment_reference" character varying(100),
        "notes" character varying(500),
        "created_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_chifa_claim" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_chifa_claim_number" UNIQUE ("clinic_id", "number"),
        CONSTRAINT "FK_pharmacy_chifa_claim_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_chifa_claim_organism" FOREIGN KEY ("organism_id") REFERENCES "pharmacy_insurance_organism" ("id")
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_chifa_claim_clinic_status" ON "pharmacy_chifa_claim" ("clinic_id", "status")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_chifa_claim_line" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "claim_id" uuid NOT NULL,
        "clinic_id" uuid NOT NULL,
        "sale_id" uuid NOT NULL,
        "sale_number" character varying(40) NOT NULL,
        "sale_date" TIMESTAMP WITH TIME ZONE NOT NULL,
        "prescription_number" character varying(40),
        "insured_number" character varying(30) NOT NULL,
        "card_number" character varying(30),
        "beneficiary_name" character varying(150) NOT NULL,
        "beneficiary_type" character varying(12) NOT NULL,
        "sale_total" numeric(14,2) NOT NULL DEFAULT 0,
        "amount_claimed" numeric(14,2) NOT NULL,
        "amount_paid" numeric(14,2) NOT NULL DEFAULT 0,
        "status" character varying(12) NOT NULL DEFAULT 'PENDING',
        "rejection_reason" character varying(30),
        "rejection_text" character varying(255),
        CONSTRAINT "PK_pharmacy_chifa_claim_line" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_chifa_claim_line_claim" FOREIGN KEY ("claim_id") REFERENCES "pharmacy_chifa_claim" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_chifa_claim_line_sale" FOREIGN KEY ("sale_id") REFERENCES "pharmacy_sale" ("id") ON DELETE RESTRICT
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_chifa_claim_line_claim" ON "pharmacy_chifa_claim_line" ("claim_id")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_chifa_claim_line_sale" ON "pharmacy_chifa_claim_line" ("sale_id")`);

    // Sale-side Chifa fields
    await q.query(`ALTER TABLE "pharmacy_sale" ADD COLUMN IF NOT EXISTS "chifa_organism_id" uuid`);
    await q.query(`
      ALTER TABLE "pharmacy_sale_item"
        ADD COLUMN IF NOT EXISTS "reimbursement_base" numeric(12,2),
        ADD COLUMN IF NOT EXISTS "rate_applied" integer
    `);
    // Bordereau creation: unclaimed sales of one organism and period
    await q.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pharmacy_sale_chifa_unclaimed" ON "pharmacy_sale" ("clinic_id", "chifa_organism_id", "created_at")
        WHERE "chifa_claim_status" = 'UNCLAIMED'
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_pharmacy_sale_chifa_unclaimed"`);
    await q.query(`ALTER TABLE "pharmacy_sale_item" DROP COLUMN IF EXISTS "rate_applied", DROP COLUMN IF EXISTS "reimbursement_base"`);
    await q.query(`ALTER TABLE "pharmacy_sale" DROP COLUMN IF EXISTS "chifa_organism_id"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_chifa_claim_line"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_chifa_claim"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_patient_insurance"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_insurance_organism"`);
  }
}
