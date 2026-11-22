import { MigrationInterface, QueryRunner } from 'typeorm';

/** XpertPharm plan S2 — step 04: suppliers, purchase orders, goods receipts, supplier returns. */
export class CreatePharmacyPurchasing1790300000000 implements MigrationInterface {
  name = 'CreatePharmacyPurchasing1790300000000';

  public async up(q: QueryRunner): Promise<void> {
    const audit = `
        "created_by_id" uuid,
        "updated_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE`;

    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_supplier" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "name" character varying(200) NOT NULL,
        "type" character varying(15) NOT NULL DEFAULT 'WHOLESALER',
        "contact_name" character varying(150),
        "phone" character varying(30),
        "phone2" character varying(30),
        "email" character varying(150),
        "address" character varying(255),
        "wilaya" character varying(100),
        "commune" character varying(100),
        "nif" character varying(30),
        "rc" character varying(30),
        "nis" character varying(30),
        "art" character varying(30),
        "rib" character varying(40),
        "payment_terms_days" integer NOT NULL DEFAULT 30,
        "credit_limit" numeric(14,2),
        "balance" numeric(14,2) NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "notes" text,
        "legacy_code" character varying(100),
        ${audit},
        CONSTRAINT "PK_pharmacy_supplier" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_supplier_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_supplier_clinic_name" ON "pharmacy_supplier" ("clinic_id", "name")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_supplier_legacy_code" ON "pharmacy_supplier" ("legacy_code")`);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pharmacy_supplier_name"
        ON "pharmacy_supplier" ("clinic_id", lower("name")) WHERE "deleted_at" IS NULL
    `);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_supplier_ledger" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "supplier_id" uuid NOT NULL,
        "type" character varying(20) NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "running_balance" numeric(14,2) NOT NULL,
        "method" character varying(10),
        "reference" character varying(100),
        "entry_date" date NOT NULL,
        "source_type" character varying(25),
        "source_id" uuid,
        "source_number" character varying(40),
        "note" character varying(255),
        "user_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_supplier_ledger" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_supplier_ledger_supplier" FOREIGN KEY ("supplier_id") REFERENCES "pharmacy_supplier" ("id") ON DELETE RESTRICT
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_supplier_ledger_supplier" ON "pharmacy_supplier_ledger" ("supplier_id", "created_at")`);

    // Purchase orders
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_purchase_order" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "number" character varying(40) NOT NULL,
        "supplier_id" uuid NOT NULL,
        "branch_id" uuid,
        "status" character varying(20) NOT NULL DEFAULT 'DRAFT',
        "order_date" date NOT NULL,
        "expected_date" date,
        "notes" text,
        "total_ht" numeric(14,2) NOT NULL DEFAULT 0,
        "total_tva" numeric(14,2) NOT NULL DEFAULT 0,
        "total_ttc" numeric(14,2) NOT NULL DEFAULT 0,
        "sent_at" TIMESTAMP WITH TIME ZONE,
        "sent_via" character varying(15),
        ${audit},
        CONSTRAINT "PK_pharmacy_purchase_order" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_purchase_order_number" UNIQUE ("clinic_id", "number"),
        CONSTRAINT "FK_pharmacy_po_supplier" FOREIGN KEY ("supplier_id") REFERENCES "pharmacy_supplier" ("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_pharmacy_po_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_po_clinic_status" ON "pharmacy_purchase_order" ("clinic_id", "status")`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_purchase_order_item" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "order_id" uuid NOT NULL,
        "product_id" uuid NOT NULL,
        "qty_ordered" integer NOT NULL,
        "qty_received" integer NOT NULL DEFAULT 0,
        "unit_price_ht" numeric(12,2) NOT NULL DEFAULT 0,
        "tva_rate" numeric(5,2) NOT NULL DEFAULT 0,
        "discount_rate" numeric(5,2) NOT NULL DEFAULT 0,
        "line_total_ht" numeric(14,2) NOT NULL DEFAULT 0,
        "position" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_pharmacy_purchase_order_item" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_po_item_order" FOREIGN KEY ("order_id") REFERENCES "pharmacy_purchase_order" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_po_item_product" FOREIGN KEY ("product_id") REFERENCES "pharmacy_product" ("id") ON DELETE RESTRICT,
        CONSTRAINT "CHK_pharmacy_po_item_qty" CHECK ("qty_ordered" > 0 AND "qty_received" >= 0)
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_po_item_order" ON "pharmacy_purchase_order_item" ("order_id")`);

    // Goods receipts
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_goods_receipt" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "number" character varying(40) NOT NULL,
        "supplier_id" uuid NOT NULL,
        "purchase_order_id" uuid,
        "branch_id" uuid,
        "status" character varying(15) NOT NULL DEFAULT 'DRAFT',
        "receipt_date" date NOT NULL,
        "supplier_invoice_number" character varying(60),
        "supplier_invoice_date" date,
        "delivery_note_number" character varying(60),
        "notes" text,
        "total_ht" numeric(14,2) NOT NULL DEFAULT 0,
        "total_tva" numeric(14,2) NOT NULL DEFAULT 0,
        "discount_total" numeric(14,2) NOT NULL DEFAULT 0,
        "total_ttc" numeric(14,2) NOT NULL DEFAULT 0,
        "validated_at" TIMESTAMP WITH TIME ZONE,
        "validated_by_id" uuid,
        ${audit},
        CONSTRAINT "PK_pharmacy_goods_receipt" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_goods_receipt_number" UNIQUE ("clinic_id", "number"),
        CONSTRAINT "FK_pharmacy_gr_supplier" FOREIGN KEY ("supplier_id") REFERENCES "pharmacy_supplier" ("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_pharmacy_gr_order" FOREIGN KEY ("purchase_order_id") REFERENCES "pharmacy_purchase_order" ("id") ON DELETE SET NULL,
        CONSTRAINT "FK_pharmacy_gr_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_gr_clinic_status" ON "pharmacy_goods_receipt" ("clinic_id", "status")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_gr_order" ON "pharmacy_goods_receipt" ("purchase_order_id")`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_goods_receipt_item" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "receipt_id" uuid NOT NULL,
        "product_id" uuid NOT NULL,
        "purchase_order_item_id" uuid,
        "batch_number" character varying(100),
        "expiry_date" date,
        "qty_received" integer NOT NULL DEFAULT 0,
        "qty_free" integer NOT NULL DEFAULT 0,
        "unit_price_ht" numeric(12,2) NOT NULL DEFAULT 0,
        "tva_rate" numeric(5,2) NOT NULL DEFAULT 0,
        "discount_rate" numeric(5,2) NOT NULL DEFAULT 0,
        "ppa_on_box" numeric(12,2),
        "shp" numeric(12,2),
        "line_total_ht" numeric(14,2) NOT NULL DEFAULT 0,
        "update_product_price" boolean NOT NULL DEFAULT true,
        "lot_id" uuid,
        "position" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_pharmacy_goods_receipt_item" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_gr_item_receipt" FOREIGN KEY ("receipt_id") REFERENCES "pharmacy_goods_receipt" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_gr_item_product" FOREIGN KEY ("product_id") REFERENCES "pharmacy_product" ("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_pharmacy_gr_item_lot" FOREIGN KEY ("lot_id") REFERENCES "pharmacy_lot" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_pharmacy_gr_item_qty" CHECK ("qty_received" >= 0 AND "qty_free" >= 0)
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_gr_item_receipt" ON "pharmacy_goods_receipt_item" ("receipt_id")`);

    // Supplier returns
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_supplier_return" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "number" character varying(40) NOT NULL,
        "supplier_id" uuid NOT NULL,
        "reason" character varying(15) NOT NULL,
        "status" character varying(15) NOT NULL DEFAULT 'DRAFT',
        "credit_note_number" character varying(60),
        "notes" text,
        "total" numeric(14,2) NOT NULL DEFAULT 0,
        "validated_at" TIMESTAMP WITH TIME ZONE,
        "validated_by_id" uuid,
        ${audit},
        CONSTRAINT "PK_pharmacy_supplier_return" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_supplier_return_number" UNIQUE ("clinic_id", "number"),
        CONSTRAINT "FK_pharmacy_sret_supplier" FOREIGN KEY ("supplier_id") REFERENCES "pharmacy_supplier" ("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_pharmacy_sret_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_sret_clinic_status" ON "pharmacy_supplier_return" ("clinic_id", "status")`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_supplier_return_item" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "return_id" uuid NOT NULL,
        "product_id" uuid NOT NULL,
        "lot_id" uuid NOT NULL,
        "qty" integer NOT NULL,
        "unit_cost" numeric(12,4) NOT NULL DEFAULT 0,
        "line_total" numeric(14,2) NOT NULL DEFAULT 0,
        CONSTRAINT "PK_pharmacy_supplier_return_item" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_sret_item_return" FOREIGN KEY ("return_id") REFERENCES "pharmacy_supplier_return" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_sret_item_lot" FOREIGN KEY ("lot_id") REFERENCES "pharmacy_lot" ("id") ON DELETE RESTRICT,
        CONSTRAINT "CHK_pharmacy_sret_item_qty" CHECK ("qty" > 0)
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_sret_item_return" ON "pharmacy_supplier_return_item" ("return_id")`);

    // Link products / lots to suppliers
    await q.query(`
      DO $$ BEGIN
        ALTER TABLE "pharmacy_product" ADD CONSTRAINT "FK_pharmacy_product_default_supplier"
          FOREIGN KEY ("default_supplier_id") REFERENCES "pharmacy_supplier" ("id") ON DELETE SET NULL;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    `);
    await q.query(`
      DO $$ BEGIN
        ALTER TABLE "pharmacy_lot" ADD CONSTRAINT "FK_pharmacy_lot_supplier"
          FOREIGN KEY ("supplier_id") REFERENCES "pharmacy_supplier" ("id") ON DELETE SET NULL;
      EXCEPTION WHEN duplicate_object THEN NULL; END $$;
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "pharmacy_lot" DROP CONSTRAINT IF EXISTS "FK_pharmacy_lot_supplier"`);
    await q.query(`ALTER TABLE "pharmacy_product" DROP CONSTRAINT IF EXISTS "FK_pharmacy_product_default_supplier"`);
    for (const t of [
      'pharmacy_supplier_return_item',
      'pharmacy_supplier_return',
      'pharmacy_goods_receipt_item',
      'pharmacy_goods_receipt',
      'pharmacy_purchase_order_item',
      'pharmacy_purchase_order',
      'pharmacy_supplier_ledger',
      'pharmacy_supplier',
    ]) {
      await q.query(`DROP TABLE IF EXISTS "${t}"`);
    }
  }
}
