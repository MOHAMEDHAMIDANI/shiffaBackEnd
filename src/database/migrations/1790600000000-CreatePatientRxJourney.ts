import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * XpertPharm plan S5 — step 08: patient prescription journey.
 * Prompts, patient requests to pharmacies, favourite pharmacies, delivery
 * addresses, and the link between reminders and prescription lines.
 * The delivery tables are in 1790600000001.
 */
export class CreatePatientRxJourney1790600000000 implements MigrationInterface {
  name = 'CreatePatientRxJourney1790600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_rx_prompt" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "prescription_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "status" character varying(12) NOT NULL DEFAULT 'PENDING',
        "resolved_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_rx_prompt" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_rx_prompt" UNIQUE ("prescription_id", "user_id"),
        CONSTRAINT "FK_pharmacy_rx_prompt_prescription" FOREIGN KEY ("prescription_id") REFERENCES "prescription" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_rx_prompt_user" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE CASCADE
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_rx_prompt_user" ON "pharmacy_rx_prompt" ("user_id", "status")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_rx_request" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "number" character varying(40) NOT NULL,
        "clinic_id" uuid NOT NULL,
        "branch_id" uuid,
        "prescription_id" uuid NOT NULL,
        "patient_id" uuid,
        "user_id" uuid NOT NULL,
        "group_id" uuid NOT NULL,
        "item_ids" uuid[] NOT NULL,
        "fulfillment_mode" character varying(10) NOT NULL,
        "address_id" uuid,
        "delivery_address" jsonb,
        "status" character varying(20) NOT NULL DEFAULT 'SENT',
        "rejection_reason" character varying(25),
        "rejection_text" character varying(255),
        "quote_lines" jsonb NOT NULL DEFAULT '[]',
        "quoted_total" numeric(12,2),
        "delivery_fee" numeric(12,2),
        "estimated_ready_at" TIMESTAMP WITH TIME ZONE,
        "patient_note" character varying(500),
        "pharmacy_note" character varying(500),
        "pickup_code" character varying(6) NOT NULL,
        "status_history" jsonb NOT NULL DEFAULT '[]',
        "reservations" jsonb NOT NULL DEFAULT '[]',
        "expires_at" TIMESTAMP WITH TIME ZONE,
        "distance_km" numeric(7,2),
        "dispense_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_rx_request" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_rx_request_number" UNIQUE ("clinic_id", "number"),
        CONSTRAINT "FK_pharmacy_rx_request_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_rx_request_prescription" FOREIGN KEY ("prescription_id") REFERENCES "prescription" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_rx_request_user" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_rx_request_dispense" FOREIGN KEY ("dispense_id") REFERENCES "pharmacy_dispense" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_pharmacy_rx_request_mode" CHECK ("fulfillment_mode" IN ('PICKUP', 'DELIVERY'))
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_rx_request_clinic_status" ON "pharmacy_rx_request" ("clinic_id", "status")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_rx_request_user" ON "pharmacy_rx_request" ("user_id", "created_at")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_rx_request_prescription" ON "pharmacy_rx_request" ("prescription_id")`);
    // The expiry job only looks at open requests with a deadline
    await q.query(`
      CREATE INDEX IF NOT EXISTS "IDX_pharmacy_rx_request_expiry" ON "pharmacy_rx_request" ("expires_at")
        WHERE "expires_at" IS NOT NULL AND "status" IN ('SENT', 'ACCEPTED', 'PREPARING', 'READY')
    `);
    await q.query(`
      ALTER TABLE "pharmacy_dispense"
        DROP CONSTRAINT IF EXISTS "FK_pharmacy_dispense_request",
        ADD CONSTRAINT "FK_pharmacy_dispense_request" FOREIGN KEY ("pharmacy_request_id") REFERENCES "pharmacy_rx_request" ("id") ON DELETE SET NULL
    `);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "patient_favorite_pharmacy" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "clinic_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_patient_favorite_pharmacy" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_patient_favorite_pharmacy" UNIQUE ("user_id", "clinic_id"),
        CONSTRAINT "FK_patient_favorite_pharmacy_user" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_patient_favorite_pharmacy_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE
      )
    `);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "patient_address" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" uuid NOT NULL,
        "label" character varying(50) NOT NULL,
        "address_line" character varying(255) NOT NULL,
        "wilaya" character varying(100),
        "commune" character varying(100),
        "lat" double precision,
        "lng" double precision,
        "phone" character varying(30),
        "instructions" character varying(255),
        "is_default" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_patient_address" PRIMARY KEY ("id"),
        CONSTRAINT "FK_patient_address_user" FOREIGN KEY ("user_id") REFERENCES "user" ("id") ON DELETE CASCADE
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_patient_address_user" ON "patient_address" ("user_id")`);

    // Reminders created from a dispense (camelCase columns, like the rest of this table)
    await q.query(`
      ALTER TABLE "medication_reminder"
        ADD COLUMN IF NOT EXISTS "prescriptionId" uuid,
        ADD COLUMN IF NOT EXISTS "prescriptionItemId" uuid,
        ADD COLUMN IF NOT EXISTS "needsReview" boolean NOT NULL DEFAULT false
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_medication_reminder_rx_item"
        ON "medication_reminder" ("userId", "prescriptionItemId") WHERE "prescriptionItemId" IS NOT NULL
    `);

    // Matching looks products up by DCI per pharmacy (catalogue id index exists since S1)
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_product_clinic_dci" ON "pharmacy_product" ("clinic_id", lower("dci"))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_pharmacy_product_clinic_dci"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_medication_reminder_rx_item"`);
    await q.query(`
      ALTER TABLE "medication_reminder"
        DROP COLUMN IF EXISTS "needsReview",
        DROP COLUMN IF EXISTS "prescriptionItemId",
        DROP COLUMN IF EXISTS "prescriptionId"
    `);
    await q.query(`DROP TABLE IF EXISTS "patient_address"`);
    await q.query(`DROP TABLE IF EXISTS "patient_favorite_pharmacy"`);
    await q.query(`ALTER TABLE "pharmacy_dispense" DROP CONSTRAINT IF EXISTS "FK_pharmacy_dispense_request"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_rx_request"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_rx_prompt"`);
  }
}
