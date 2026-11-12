import { MigrationInterface, QueryRunner } from 'typeorm';

/** XpertPharm plan S3 — steps 05 & 06: cash register, counter sales, held carts, customer returns. */
export class CreatePharmacyCashAndSales1790400000000 implements MigrationInterface {
  name = 'CreatePharmacyCashAndSales1790400000000';

  public async up(q: QueryRunner): Promise<void> {
    const audit = `
        "created_by_id" uuid,
        "updated_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE`;

    // ── Cash register ───────────────────────────────────────────────────
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_cash_register" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "name" character varying(60) NOT NULL,
        "branch_id" uuid,
        "is_active" boolean NOT NULL DEFAULT true,
        ${audit},
        CONSTRAINT "PK_pharmacy_cash_register" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_cash_register_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE
      )
    `);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_cash_session" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "register_id" uuid NOT NULL,
        "number" character varying(40) NOT NULL,
        "status" character varying(10) NOT NULL DEFAULT 'OPEN',
        "opened_by_id" uuid NOT NULL,
        "opened_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "opening_float" numeric(14,2) NOT NULL DEFAULT 0,
        "closed_by_id" uuid,
        "closed_at" TIMESTAMP WITH TIME ZONE,
        "expected_cash" numeric(14,2),
        "counted_cash" numeric(14,2),
        "count_detail" jsonb,
        "variance" numeric(14,2),
        "variance_reason" character varying(255),
        "totals" jsonb,
        "owner_note" character varying(255),
        CONSTRAINT "PK_pharmacy_cash_session" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_cash_session_register" FOREIGN KEY ("register_id") REFERENCES "pharmacy_cash_register" ("id") ON DELETE RESTRICT
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_cash_session_clinic_status" ON "pharmacy_cash_session" ("clinic_id", "status")`);
    // One open session per register and per cashier
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pharmacy_cash_session_open_register" ON "pharmacy_cash_session" ("register_id") WHERE "status" = 'OPEN'`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_pharmacy_cash_session_open_user" ON "pharmacy_cash_session" ("clinic_id", "opened_by_id") WHERE "status" = 'OPEN'`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_cash_movement" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "session_id" uuid NOT NULL,
        "type" character varying(20) NOT NULL,
        "method" character varying(10) NOT NULL DEFAULT 'CASH',
        "amount" numeric(14,2) NOT NULL,
        "source_type" character varying(25),
        "source_id" uuid,
        "source_number" character varying(40),
        "label" character varying(255),
        "user_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_cash_movement" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_cash_movement_session" FOREIGN KEY ("session_id") REFERENCES "pharmacy_cash_session" ("id") ON DELETE RESTRICT
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_cash_movement_session" ON "pharmacy_cash_movement" ("session_id", "created_at")`);

    // ── Sales ───────────────────────────────────────────────────────────
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_sale" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "number" character varying(40) NOT NULL,
        "branch_id" uuid,
        "cash_session_id" uuid,
        "sold_by_id" uuid NOT NULL,
        "type" character varying(15) NOT NULL DEFAULT 'COUNTER',
        "patient_id" uuid,
        "customer_account_id" uuid,
        "customer_name" character varying(150),
        "customer_phone" character varying(30),
        "dispense_id" uuid,
        "patient_insurance_id" uuid,
        "subtotal" numeric(14,2) NOT NULL DEFAULT 0,
        "discount_total" numeric(14,2) NOT NULL DEFAULT 0,
        "tva_total" numeric(14,2) NOT NULL DEFAULT 0,
        "total" numeric(14,2) NOT NULL DEFAULT 0,
        "patient_total" numeric(14,2) NOT NULL DEFAULT 0,
        "payer_total" numeric(14,2) NOT NULL DEFAULT 0,
        "cost_total" numeric(14,2) NOT NULL DEFAULT 0,
        "status" character varying(20) NOT NULL DEFAULT 'COMPLETED',
        "chifa_claim_status" character varying(15) NOT NULL DEFAULT 'NONE',
        "notes" character varying(255),
        "void_reason" character varying(255),
        "voided_by_id" uuid,
        "voided_at" TIMESTAMP WITH TIME ZONE,
        ${audit},
        CONSTRAINT "PK_pharmacy_sale" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_sale_number" UNIQUE ("clinic_id", "number"),
        CONSTRAINT "FK_pharmacy_sale_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_sale_session" FOREIGN KEY ("cash_session_id") REFERENCES "pharmacy_cash_session" ("id") ON DELETE SET NULL
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_sale_clinic_date" ON "pharmacy_sale" ("clinic_id", "created_at")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_sale_session" ON "pharmacy_sale" ("cash_session_id")`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_sale_item" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "sale_id" uuid NOT NULL,
        "product_id" uuid NOT NULL,
        "lot_id" uuid NOT NULL,
        "product_name" character varying(255) NOT NULL,
        "qty" integer NOT NULL,
        "unit_price" numeric(12,2) NOT NULL,
        "discount_rate" numeric(5,2) NOT NULL DEFAULT 0,
        "discount_amount" numeric(14,2) NOT NULL DEFAULT 0,
        "tva_rate" numeric(5,2) NOT NULL DEFAULT 0,
        "line_total" numeric(14,2) NOT NULL,
        "unit_cost" numeric(12,4) NOT NULL DEFAULT 0,
        "patient_share" numeric(14,2) NOT NULL DEFAULT 0,
        "payer_share" numeric(14,2) NOT NULL DEFAULT 0,
        "qty_returned" integer NOT NULL DEFAULT 0,
        "prescription_item_id" uuid,
        CONSTRAINT "PK_pharmacy_sale_item" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_sale_item_sale" FOREIGN KEY ("sale_id") REFERENCES "pharmacy_sale" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_sale_item_product" FOREIGN KEY ("product_id") REFERENCES "pharmacy_product" ("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_pharmacy_sale_item_lot" FOREIGN KEY ("lot_id") REFERENCES "pharmacy_lot" ("id") ON DELETE RESTRICT,
        CONSTRAINT "CHK_pharmacy_sale_item_qty" CHECK ("qty" > 0 AND "qty_returned" >= 0 AND "qty_returned" <= "qty")
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_sale_item_sale" ON "pharmacy_sale_item" ("sale_id")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_sale_item_product" ON "pharmacy_sale_item" ("product_id")`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_sale_payment" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "sale_id" uuid NOT NULL,
        "method" character varying(10) NOT NULL,
        "amount" numeric(14,2) NOT NULL,
        "reference" character varying(100),
        "tendered" numeric(14,2),
        "change_given" numeric(14,2),
        CONSTRAINT "PK_pharmacy_sale_payment" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_sale_payment_sale" FOREIGN KEY ("sale_id") REFERENCES "pharmacy_sale" ("id") ON DELETE CASCADE
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_sale_payment_sale" ON "pharmacy_sale_payment" ("sale_id")`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_held_sale" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "label" character varying(100),
        "cart" jsonb NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_held_sale" PRIMARY KEY ("id")
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_held_sale_user" ON "pharmacy_held_sale" ("clinic_id", "user_id")`);

    // ── Customer returns ────────────────────────────────────────────────
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_customer_return" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "number" character varying(40) NOT NULL,
        "sale_id" uuid NOT NULL,
        "cash_session_id" uuid,
        "reason" character varying(255) NOT NULL,
        "refund_method" character varying(15) NOT NULL DEFAULT 'CASH',
        "total" numeric(14,2) NOT NULL DEFAULT 0,
        ${audit},
        CONSTRAINT "PK_pharmacy_customer_return" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_customer_return_number" UNIQUE ("clinic_id", "number"),
        CONSTRAINT "FK_pharmacy_customer_return_sale" FOREIGN KEY ("sale_id") REFERENCES "pharmacy_sale" ("id") ON DELETE RESTRICT
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_customer_return_sale" ON "pharmacy_customer_return" ("sale_id")`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_customer_return_item" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "return_id" uuid NOT NULL,
        "sale_item_id" uuid NOT NULL,
        "product_id" uuid NOT NULL,
        "product_name" character varying(255) NOT NULL,
        "lot_id" uuid NOT NULL,
        "qty" integer NOT NULL,
        "restock" boolean NOT NULL DEFAULT true,
        "amount" numeric(14,2) NOT NULL,
        CONSTRAINT "PK_pharmacy_customer_return_item" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_customer_return_item_return" FOREIGN KEY ("return_id") REFERENCES "pharmacy_customer_return" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_customer_return_item_sale_item" FOREIGN KEY ("sale_item_id") REFERENCES "pharmacy_sale_item" ("id") ON DELETE RESTRICT,
        CONSTRAINT "CHK_pharmacy_customer_return_item_qty" CHECK ("qty" > 0)
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_customer_return_item_return" ON "pharmacy_customer_return_item" ("return_id")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of [
      'pharmacy_customer_return_item',
      'pharmacy_customer_return',
      'pharmacy_held_sale',
      'pharmacy_sale_payment',
      'pharmacy_sale_item',
      'pharmacy_sale',
      'pharmacy_cash_movement',
      'pharmacy_cash_session',
      'pharmacy_cash_register',
    ]) {
      await q.query(`DROP TABLE IF EXISTS "${t}"`);
    }
  }
}
