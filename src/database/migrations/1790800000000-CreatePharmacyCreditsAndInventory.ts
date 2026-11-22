import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * XpertPharm plan S7 — step 13 (customer credits) and step 14 (physical inventory).
 */
export class CreatePharmacyCreditsAndInventory1790800000000 implements MigrationInterface {
  name = 'CreatePharmacyCreditsAndInventory1790800000000';

  public async up(q: QueryRunner): Promise<void> {
    // ── Customer credit accounts ─────────────────────────────────────────
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_customer_account" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "patient_id" uuid,
        "user_id" uuid,
        "name" character varying(150) NOT NULL,
        "phone" character varying(30),
        "address" character varying(255),
        "national_id" character varying(40),
        "credit_limit" numeric(14,2) NOT NULL,
        "balance" numeric(14,2) NOT NULL DEFAULT 0,
        "status" character varying(10) NOT NULL DEFAULT 'ACTIVE',
        "notes" character varying(500),
        "legacy_code" character varying(60),
        "last_purchase_at" TIMESTAMP WITH TIME ZONE,
        "last_payment_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_customer_account" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_customer_account_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_pharmacy_customer_account_limit" CHECK ("credit_limit" > 0)
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_customer_account_clinic" ON "pharmacy_customer_account" ("clinic_id", "status")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_customer_account_user" ON "pharmacy_customer_account" ("user_id")`);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pharmacy_customer_account_legacy" ON "pharmacy_customer_account" ("clinic_id", "legacy_code")
        WHERE "legacy_code" IS NOT NULL
    `);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_credit_entry" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "account_id" uuid NOT NULL,
        "type" character varying(20) NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "running_balance" numeric(14,2) NOT NULL,
        "sale_id" uuid,
        "sale_number" character varying(40),
        "return_id" uuid,
        "payment_method" character varying(10),
        "cash_session_id" uuid,
        "reference" character varying(100),
        "note" character varying(255),
        "user_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_credit_entry" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_credit_entry_account" FOREIGN KEY ("account_id") REFERENCES "pharmacy_customer_account" ("id") ON DELETE RESTRICT
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_credit_entry_account" ON "pharmacy_credit_entry" ("account_id", "created_at")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_credit_entry_clinic_type" ON "pharmacy_credit_entry" ("clinic_id", "type", "created_at")`);
    // The credit ledger is append-only (same protection as the stock ledger)
    await q.query(`
      CREATE OR REPLACE FUNCTION pharmacy_credit_entry_append_only() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'pharmacy_credit_entry is append-only (% not allowed)', TG_OP;
      END;
      $$ LANGUAGE plpgsql
    `);
    await q.query(`DROP TRIGGER IF EXISTS "TRG_pharmacy_credit_entry_append_only" ON "pharmacy_credit_entry"`);
    await q.query(`
      CREATE TRIGGER "TRG_pharmacy_credit_entry_append_only"
        BEFORE UPDATE OR DELETE ON "pharmacy_credit_entry"
        FOR EACH ROW EXECUTE FUNCTION pharmacy_credit_entry_append_only()
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_sale_customer_account" ON "pharmacy_sale" ("customer_account_id")`);

    // ── Physical inventory ───────────────────────────────────────────────
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_inventory_session" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "number" character varying(40) NOT NULL,
        "type" character varying(20) NOT NULL,
        "scope" jsonb NOT NULL DEFAULT '{}',
        "freeze_mode" character varying(25) NOT NULL DEFAULT 'ALLOW_SALES_WITH_DELTA',
        "status" character varying(12) NOT NULL DEFAULT 'DRAFT',
        "label" character varying(255),
        "started_at" TIMESTAMP WITH TIME ZONE,
        "started_by_id" uuid,
        "validated_at" TIMESTAMP WITH TIME ZONE,
        "validated_by_id" uuid,
        "expected_value" numeric(16,2) NOT NULL DEFAULT 0,
        "counted_value" numeric(16,2) NOT NULL DEFAULT 0,
        "variance_value" numeric(16,2) NOT NULL DEFAULT 0,
        "line_count" integer NOT NULL DEFAULT 0,
        "lines_counted" integer NOT NULL DEFAULT 0,
        "lines_with_variance" integer NOT NULL DEFAULT 0,
        "created_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_inventory_session" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_inventory_session_number" UNIQUE ("clinic_id", "number"),
        CONSTRAINT "FK_pharmacy_inventory_session_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_inventory_session_clinic_status" ON "pharmacy_inventory_session" ("clinic_id", "status")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_inventory_count" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "session_id" uuid NOT NULL,
        "product_id" uuid NOT NULL,
        "product_name" character varying(255) NOT NULL,
        "shelf_location" character varying(60),
        "lot_id" uuid,
        "batch_number" character varying(100),
        "expiry_date" date,
        "expected_qty" integer NOT NULL DEFAULT 0,
        "counted_qty" integer,
        "movements_since_snapshot" integer NOT NULL DEFAULT 0,
        "variance_qty" integer NOT NULL DEFAULT 0,
        "unit_cost" numeric(12,4) NOT NULL DEFAULT 0,
        "variance_value" numeric(16,2) NOT NULL DEFAULT 0,
        "needs_recount" boolean NOT NULL DEFAULT false,
        "counted_by_id" uuid,
        "counted_at" TIMESTAMP WITH TIME ZONE,
        "note" character varying(500),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_inventory_count" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_inventory_count_session" FOREIGN KEY ("session_id") REFERENCES "pharmacy_inventory_session" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_inventory_count_product" FOREIGN KEY ("product_id") REFERENCES "pharmacy_product" ("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_pharmacy_inventory_count_qty" CHECK ("counted_qty" IS NULL OR "counted_qty" >= 0)
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_inventory_count_session" ON "pharmacy_inventory_count" ("session_id")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_inventory_count_product" ON "pharmacy_inventory_count" ("product_id")`);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pharmacy_inventory_count_lot" ON "pharmacy_inventory_count" ("session_id", "lot_id")
        WHERE "lot_id" IS NOT NULL
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "pharmacy_inventory_count"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_inventory_session"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_pharmacy_sale_customer_account"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_credit_entry"`);
    await q.query(`DROP FUNCTION IF EXISTS pharmacy_credit_entry_append_only()`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_customer_account"`);
  }
}
