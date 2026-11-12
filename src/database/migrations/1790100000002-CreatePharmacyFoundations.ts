import { MigrationInterface, QueryRunner } from 'typeorm';

/** Pharmacy module foundations (XpertPharm plan, step 01 §E/§F). */
export class CreatePharmacyFoundations1790100000002 implements MigrationInterface {
  name = 'CreatePharmacyFoundations1790100000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_sequence" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "doc_type" character varying(10) NOT NULL,
        "year" integer NOT NULL,
        "last_value" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_pharmacy_sequence" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_sequence" UNIQUE ("clinic_id", "doc_type", "year")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_settings" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "shp_amount" numeric(12,2) NOT NULL DEFAULT 0,
        "default_margin_rate" numeric(5,2) NOT NULL DEFAULT 0,
        "default_tva_rate" numeric(5,2) NOT NULL DEFAULT 0,
        "price_rounding" character varying(10) NOT NULL DEFAULT 'NONE',
        "max_counter_discount" numeric(5,2) NOT NULL DEFAULT 0,
        "show_prices_publicly" boolean NOT NULL DEFAULT false,
        "low_stock_default" integer NOT NULL DEFAULT 5,
        "expiry_alert_days" integer NOT NULL DEFAULT 90,
        "cover_days" integer NOT NULL DEFAULT 30,
        "allow_negative_stock" boolean NOT NULL DEFAULT false,
        "inventory_recount_threshold" integer NOT NULL DEFAULT 5,
        "require_cash_session_for_sale" boolean NOT NULL DEFAULT true,
        "cash_variance_tolerance" numeric(12,2) NOT NULL DEFAULT 0,
        "receipt_header" text,
        "receipt_footer" text,
        "receipt_paper" character varying(10) NOT NULL DEFAULT 'MM80',
        "auto_print_receipt" boolean NOT NULL DEFAULT true,
        "accepts_rx_requests" boolean NOT NULL DEFAULT true,
        "request_auto_expire_minutes" integer NOT NULL DEFAULT 120,
        "reservation_hold_hours" integer NOT NULL DEFAULT 48,
        "delivery_enabled" boolean NOT NULL DEFAULT false,
        "delivery_radius_km" numeric(6,2) NOT NULL DEFAULT 5,
        "delivery_fee" numeric(12,2) NOT NULL DEFAULT 0,
        "chifa_enabled" boolean NOT NULL DEFAULT false,
        "chifa_agreement_number" character varying(50),
        "shp_reimbursed" boolean NOT NULL DEFAULT true,
        "default_credit_limit" numeric(12,2) NOT NULL DEFAULT 5000,
        "show_credit_to_patient" boolean NOT NULL DEFAULT false,
        "updated_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_settings" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_settings_clinic" UNIQUE ("clinic_id"),
        CONSTRAINT "FK_pharmacy_settings_clinic" FOREIGN KEY ("clinic_id")
          REFERENCES "clinic" ("id") ON DELETE CASCADE
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "pharmacy_settings"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "pharmacy_sequence"`);
  }
}
