import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * XpertPharm plan S4 — step 07: prescription dispensing.
 * Dispense events + lines, paper prescriptions, controlled-drug register,
 * prescription access log, and two prescription columns.
 */
export class CreatePharmacyDispensing1790500000000 implements MigrationInterface {
  name = 'CreatePharmacyDispensing1790500000000';

  public async up(q: QueryRunner): Promise<void> {
    const audit = `
        "created_by_id" uuid,
        "updated_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE`;

    await q.query(`
      ALTER TABLE "prescription"
        ADD COLUMN IF NOT EXISTS "dispensing_pharmacy_id" uuid,
        ADD COLUMN IF NOT EXISTS "dispensed_by_user_id" uuid
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_prescription_dispensing_pharmacy" ON "prescription" ("dispensing_pharmacy_id")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_external_prescription" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "prescriber_name" character varying(150) NOT NULL,
        "prescriber_specialty" character varying(100),
        "prescriber_phone" character varying(30),
        "prescriber_order_number" character varying(40),
        "prescriber_facility" character varying(150),
        "prescription_date" date NOT NULL,
        "patient_id" uuid,
        "patient_name" character varying(150) NOT NULL,
        "patient_phone" character varying(30),
        "patient_birth_year" integer,
        "scan_url" character varying(500),
        "notes" character varying(500),
        "dispensing_status" character varying(25) NOT NULL DEFAULT 'NOT_DISPENSED',
        ${audit},
        CONSTRAINT "PK_pharmacy_external_prescription" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_external_prescription_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE
      )
    `);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_external_prescription_item" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "external_prescription_id" uuid NOT NULL,
        "medication_id" uuid,
        "product_id" uuid,
        "name" character varying(255) NOT NULL,
        "dosage" character varying(100),
        "frequency" character varying(150),
        "duration_days" integer,
        "quantity" integer NOT NULL DEFAULT 1,
        "dispensed_qty" integer NOT NULL DEFAULT 0,
        "instructions" character varying(255),
        "position" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_pharmacy_external_prescription_item" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_ext_rx_item_rx" FOREIGN KEY ("external_prescription_id") REFERENCES "pharmacy_external_prescription" ("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_pharmacy_ext_rx_item_qty" CHECK ("quantity" > 0 AND "dispensed_qty" >= 0 AND "dispensed_qty" <= "quantity")
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_ext_rx_item_rx" ON "pharmacy_external_prescription_item" ("external_prescription_id")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_dispense" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "number" character varying(40) NOT NULL,
        "prescription_id" uuid,
        "external_prescription_id" uuid,
        "pharmacy_request_id" uuid,
        "patient_id" uuid,
        "patient_name" character varying(150),
        "prescriber_name" character varying(150),
        "prescription_number" character varying(40),
        "pharmacist_id" uuid NOT NULL,
        "sale_id" uuid,
        "channel" character varying(10) NOT NULL,
        "is_partial" boolean NOT NULL DEFAULT false,
        "notes" character varying(500),
        ${audit},
        CONSTRAINT "PK_pharmacy_dispense" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_dispense_number" UNIQUE ("clinic_id", "number"),
        CONSTRAINT "FK_pharmacy_dispense_prescription" FOREIGN KEY ("prescription_id") REFERENCES "prescription" ("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_pharmacy_dispense_external" FOREIGN KEY ("external_prescription_id") REFERENCES "pharmacy_external_prescription" ("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_pharmacy_dispense_sale" FOREIGN KEY ("sale_id") REFERENCES "pharmacy_sale" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_pharmacy_dispense_source" CHECK ("prescription_id" IS NOT NULL OR "external_prescription_id" IS NOT NULL)
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_dispense_clinic_date" ON "pharmacy_dispense" ("clinic_id", "created_at")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_dispense_prescription" ON "pharmacy_dispense" ("prescription_id")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_dispense_external" ON "pharmacy_dispense" ("external_prescription_id")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_dispense_item" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "dispense_id" uuid NOT NULL,
        "prescription_item_id" uuid,
        "external_item_id" uuid,
        "prescribed_name" character varying(255) NOT NULL,
        "product_id" uuid NOT NULL,
        "product_name" character varying(255) NOT NULL,
        "qty" integer NOT NULL,
        "is_substitution" boolean NOT NULL DEFAULT false,
        "substitution_reason" character varying(25),
        "notes" character varying(255),
        CONSTRAINT "PK_pharmacy_dispense_item" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_dispense_item_dispense" FOREIGN KEY ("dispense_id") REFERENCES "pharmacy_dispense" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_dispense_item_product" FOREIGN KEY ("product_id") REFERENCES "pharmacy_product" ("id") ON DELETE RESTRICT,
        CONSTRAINT "CHK_pharmacy_dispense_item_qty" CHECK ("qty" > 0)
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_dispense_item_dispense" ON "pharmacy_dispense_item" ("dispense_id")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_psychotrope_register" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "entry_number" character varying(40) NOT NULL,
        "product_id" uuid NOT NULL,
        "product_name" character varying(255) NOT NULL,
        "psychotrope_list" character varying(30),
        "lot_id" uuid NOT NULL,
        "batch_number" character varying(100) NOT NULL,
        "qty" integer NOT NULL,
        "stock_after" integer NOT NULL,
        "dispense_id" uuid NOT NULL,
        "prescription_number" character varying(40),
        "prescriber_name" character varying(150) NOT NULL,
        "prescriber_order_number" character varying(40),
        "patient_name" character varying(150) NOT NULL,
        "patient_address" character varying(255),
        "patient_id_document" character varying(80) NOT NULL,
        "pharmacist_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_psychotrope_register" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_psychotrope_register_number" UNIQUE ("clinic_id", "entry_number"),
        CONSTRAINT "FK_pharmacy_psy_register_dispense" FOREIGN KEY ("dispense_id") REFERENCES "pharmacy_dispense" ("id") ON DELETE RESTRICT
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_psy_register_clinic_date" ON "pharmacy_psychotrope_register" ("clinic_id", "created_at")`);
    // The legal register is append-only (same protection as the stock ledger)
    await q.query(`
      CREATE OR REPLACE FUNCTION pharmacy_psychotrope_register_append_only() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'pharmacy_psychotrope_register is append-only (% not allowed)', TG_OP;
      END;
      $$ LANGUAGE plpgsql
    `);
    await q.query(`DROP TRIGGER IF EXISTS "TRG_pharmacy_psychotrope_register_append_only" ON "pharmacy_psychotrope_register"`);
    await q.query(`
      CREATE TRIGGER "TRG_pharmacy_psychotrope_register_append_only"
        BEFORE UPDATE OR DELETE ON "pharmacy_psychotrope_register"
        FOR EACH ROW EXECUTE FUNCTION pharmacy_psychotrope_register_append_only()
    `);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_prescription_access_log" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "prescription_id" uuid NOT NULL,
        "channel" character varying(10) NOT NULL,
        "user_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_prescription_access_log" PRIMARY KEY ("id")
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_rx_access_rx" ON "pharmacy_prescription_access_log" ("prescription_id", "created_at")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_rx_access_clinic" ON "pharmacy_prescription_access_log" ("clinic_id", "prescription_id", "created_at")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "pharmacy_prescription_access_log"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_psychotrope_register"`);
    await q.query(`DROP FUNCTION IF EXISTS pharmacy_psychotrope_register_append_only()`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_dispense_item"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_dispense"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_external_prescription_item"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_external_prescription"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_prescription_dispensing_pharmacy"`);
    await q.query(`ALTER TABLE "prescription" DROP COLUMN IF EXISTS "dispensed_by_user_id", DROP COLUMN IF EXISTS "dispensing_pharmacy_id"`);
  }
}
