import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * XpertPharm plan S1 — steps 02 & 03.
 *  - medication_catalog: GTIN, registration number, reference prices, CNAS flags
 *  - pharmacy_product (product card), pharmacy_lot (batch), pharmacy_stock_movement (ledger)
 *  - the ledger is append-only (trigger blocks UPDATE/DELETE)
 */
export class CreatePharmacyProductsLotsLedger1790200000000 implements MigrationInterface {
  name = 'CreatePharmacyProductsLotsLedger1790200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);

    // ── National catalog extension ─────────────────────────────────────
    await q.query(`
      ALTER TABLE "medication_catalog"
        ADD COLUMN IF NOT EXISTS "gtin" character varying(14),
        ADD COLUMN IF NOT EXISTS "registration_number" character varying(50),
        ADD COLUMN IF NOT EXISTS "ppa_reference" numeric(12,2),
        ADD COLUMN IF NOT EXISTS "tarif_reference" numeric(12,2),
        ADD COLUMN IF NOT EXISTS "is_reimbursable" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "reimbursement_rate" smallint,
        ADD COLUMN IF NOT EXISTS "therapeutic_class" character varying(150)
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_medication_catalog_gtin" ON "medication_catalog" ("gtin")`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "IDX_medication_catalog_brand_trgm" ON "medication_catalog" USING gin ("nom_de_marque" gin_trgm_ops)`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS "IDX_medication_catalog_dci_trgm" ON "medication_catalog" USING gin ("dci" gin_trgm_ops)`,
    );

    // ── Product card ───────────────────────────────────────────────────
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_product" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "branch_id" uuid,
        "medication_id" uuid,
        "name" character varying(255) NOT NULL,
        "dci" character varying(255),
        "dosage" character varying(100),
        "form" character varying(100),
        "packaging" character varying(150),
        "laboratory" character varying(150),
        "family" character varying(30) NOT NULL DEFAULT 'MEDICAMENT',
        "barcodes" text[] NOT NULL DEFAULT '{}',
        "internal_code" character varying(50),
        "legacy_code" character varying(100),
        "purchase_price_ht" numeric(12,2) NOT NULL DEFAULT 0,
        "average_cost" numeric(12,4) NOT NULL DEFAULT 0,
        "ppa" numeric(12,2),
        "shp" numeric(12,2),
        "sale_price" numeric(12,2) NOT NULL DEFAULT 0,
        "price_mode" character varying(10) NOT NULL DEFAULT 'PPA_SHP',
        "margin_rate" numeric(5,2),
        "tva_rate" numeric(5,2) NOT NULL DEFAULT 0,
        "tarif_reference" numeric(12,2),
        "is_chifa" boolean NOT NULL DEFAULT false,
        "reimbursement_rate" smallint,
        "requires_prescription" boolean NOT NULL DEFAULT false,
        "is_psychotrope" boolean NOT NULL DEFAULT false,
        "psychotrope_list" character varying(30),
        "min_stock" integer NOT NULL DEFAULT 0,
        "max_stock" integer,
        "reorder_qty" integer,
        "shelf_location" character varying(50),
        "default_supplier_id" uuid,
        "status" character varying(15) NOT NULL DEFAULT 'ACTIVE',
        "total_quantity" integer NOT NULL DEFAULT 0,
        "reserved_quantity" integer NOT NULL DEFAULT 0,
        "nearest_expiry" date,
        "stock_status" character varying(15) NOT NULL DEFAULT 'OUT_OF_STOCK',
        "created_by_id" uuid,
        "updated_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_pharmacy_product" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_product_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_product_medication" FOREIGN KEY ("medication_id") REFERENCES "medication_catalog" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_pharmacy_product_prices" CHECK ("sale_price" >= 0 AND "purchase_price_ht" >= 0 AND "average_cost" >= 0)
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_product_clinic_medication" ON "pharmacy_product" ("clinic_id", "medication_id")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_product_clinic_status" ON "pharmacy_product" ("clinic_id", "stock_status")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_product_dci" ON "pharmacy_product" ("dci")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_product_legacy_code" ON "pharmacy_product" ("legacy_code")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_product_barcodes" ON "pharmacy_product" USING gin ("barcodes")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_product_name_trgm" ON "pharmacy_product" USING gin ("name" gin_trgm_ops)`);
    // One product card per catalog medication per pharmacy (and branch), ignoring deleted ones.
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pharmacy_product_medication"
        ON "pharmacy_product" ("clinic_id", COALESCE("branch_id", '00000000-0000-0000-0000-000000000000'::uuid), "medication_id")
        WHERE "medication_id" IS NOT NULL AND "deleted_at" IS NULL
    `);

    // ── Lot ────────────────────────────────────────────────────────────
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_lot" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "product_id" uuid NOT NULL,
        "branch_id" uuid,
        "batch_number" character varying(100) NOT NULL DEFAULT 'SANS-LOT',
        "expiry_date" date,
        "quantity" integer NOT NULL DEFAULT 0,
        "reserved_qty" integer NOT NULL DEFAULT 0,
        "purchase_price" numeric(12,4) NOT NULL DEFAULT 0,
        "ppa_on_box" numeric(12,2),
        "supplier_id" uuid,
        "receipt_id" uuid,
        "received_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "status" character varying(15) NOT NULL DEFAULT 'ACTIVE',
        "created_by_id" uuid,
        "updated_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_pharmacy_lot" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_lot_product" FOREIGN KEY ("product_id") REFERENCES "pharmacy_product" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_lot_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE,
        -- quantity may go negative only when the pharmacy allows selling without stock
        CONSTRAINT "CHK_pharmacy_lot_reserved" CHECK ("reserved_qty" >= 0 AND ("reserved_qty" <= "quantity" OR "reserved_qty" = 0))
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_lot_fefo" ON "pharmacy_lot" ("product_id", "status", "expiry_date")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_lot_clinic_expiry" ON "pharmacy_lot" ("clinic_id", "expiry_date") WHERE "quantity" > 0`);

    // ── Ledger (append-only) ───────────────────────────────────────────
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_stock_movement" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "branch_id" uuid,
        "product_id" uuid NOT NULL,
        "lot_id" uuid NOT NULL,
        "type" character varying(25) NOT NULL,
        "qty_delta" integer NOT NULL,
        "qty_before" integer NOT NULL,
        "qty_after" integer NOT NULL,
        "unit_cost" numeric(12,4) NOT NULL DEFAULT 0,
        "unit_price" numeric(12,2),
        "source_type" character varying(25) NOT NULL,
        "source_id" uuid,
        "source_number" character varying(40),
        "user_id" uuid,
        "reason" character varying(255),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_stock_movement" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_movement_product" FOREIGN KEY ("product_id") REFERENCES "pharmacy_product" ("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_pharmacy_movement_lot" FOREIGN KEY ("lot_id") REFERENCES "pharmacy_lot" ("id") ON DELETE RESTRICT,
        CONSTRAINT "CHK_pharmacy_movement_math" CHECK ("qty_after" = "qty_before" + "qty_delta" OR "type" IN ('RESERVATION','RELEASE'))
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_movement_clinic_date" ON "pharmacy_stock_movement" ("clinic_id", "created_at")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_movement_product_date" ON "pharmacy_stock_movement" ("product_id", "created_at")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_movement_source" ON "pharmacy_stock_movement" ("source_type", "source_id")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_movement_lot" ON "pharmacy_stock_movement" ("lot_id")`);

    await q.query(`
      CREATE OR REPLACE FUNCTION pharmacy_stock_movement_append_only() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'pharmacy_stock_movement is append-only (% not allowed)', TG_OP;
      END;
      $$ LANGUAGE plpgsql
    `);
    await q.query(`DROP TRIGGER IF EXISTS "TRG_pharmacy_stock_movement_append_only" ON "pharmacy_stock_movement"`);
    await q.query(`
      CREATE TRIGGER "TRG_pharmacy_stock_movement_append_only"
        BEFORE UPDATE OR DELETE ON "pharmacy_stock_movement"
        FOR EACH ROW EXECUTE FUNCTION pharmacy_stock_movement_append_only()
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "pharmacy_stock_movement"`);
    await q.query(`DROP FUNCTION IF EXISTS pharmacy_stock_movement_append_only()`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_lot"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_product"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_medication_catalog_dci_trgm"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_medication_catalog_brand_trgm"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_medication_catalog_gtin"`);
    await q.query(`
      ALTER TABLE "medication_catalog"
        DROP COLUMN IF EXISTS "therapeutic_class",
        DROP COLUMN IF EXISTS "reimbursement_rate",
        DROP COLUMN IF EXISTS "is_reimbursable",
        DROP COLUMN IF EXISTS "tarif_reference",
        DROP COLUMN IF EXISTS "ppa_reference",
        DROP COLUMN IF EXISTS "registration_number",
        DROP COLUMN IF EXISTS "gtin"
    `);
  }
}
