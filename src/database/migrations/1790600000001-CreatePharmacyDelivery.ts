import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * XpertPharm plan S5 — step 09: delivery-ready backend.
 * Home deliveries of dispensed patient requests + (future) courier tracking points.
 */
export class CreatePharmacyDelivery1790600000001 implements MigrationInterface {
  name = 'CreatePharmacyDelivery1790600000001';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_delivery" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "number" character varying(40) NOT NULL,
        "clinic_id" uuid NOT NULL,
        "branch_id" uuid,
        "request_id" uuid,
        "sale_id" uuid,
        "patient_user_id" uuid NOT NULL,
        "provider" character varying(20) NOT NULL DEFAULT 'INTERNAL',
        "courier_user_id" uuid,
        "courier_name" character varying(100),
        "courier_phone" character varying(30),
        "pickup_address" character varying(255),
        "pickup_lat" double precision,
        "pickup_lng" double precision,
        "dropoff_address_id" uuid,
        "dropoff_address" character varying(255) NOT NULL,
        "dropoff_lat" double precision,
        "dropoff_lng" double precision,
        "dropoff_phone" character varying(30),
        "dropoff_instructions" character varying(255),
        "distance_km" numeric(7,2),
        "fee" numeric(12,2) NOT NULL DEFAULT 0,
        "payment_mode" character varying(20) NOT NULL DEFAULT 'PREPAID',
        "amount_to_collect" numeric(12,2) NOT NULL DEFAULT 0,
        "status" character varying(20) NOT NULL DEFAULT 'PENDING_ASSIGNMENT',
        "failure_reason" character varying(20),
        "failure_note" character varying(255),
        "otp_hash" character varying(100) NOT NULL,
        "otp_code" text NOT NULL,
        "otp_attempts" integer NOT NULL DEFAULT 0,
        "otp_overridden" boolean NOT NULL DEFAULT false,
        "proof_photo_url" character varying(500),
        "assigned_at" TIMESTAMP WITH TIME ZONE,
        "picked_up_at" TIMESTAMP WITH TIME ZONE,
        "delivered_at" TIMESTAMP WITH TIME ZONE,
        "failed_at" TIMESTAMP WITH TIME ZONE,
        "cancelled_at" TIMESTAMP WITH TIME ZONE,
        "returned_at" TIMESTAMP WITH TIME ZONE,
        "last_lat" double precision,
        "last_lng" double precision,
        "last_location_at" TIMESTAMP WITH TIME ZONE,
        "created_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pharmacy_delivery" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pharmacy_delivery_number" UNIQUE ("clinic_id", "number"),
        CONSTRAINT "FK_pharmacy_delivery_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_pharmacy_delivery_request" FOREIGN KEY ("request_id") REFERENCES "pharmacy_rx_request" ("id") ON DELETE SET NULL,
        CONSTRAINT "FK_pharmacy_delivery_sale" FOREIGN KEY ("sale_id") REFERENCES "pharmacy_sale" ("id") ON DELETE SET NULL
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_delivery_clinic_status" ON "pharmacy_delivery" ("clinic_id", "status")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_delivery_request" ON "pharmacy_delivery" ("request_id")`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_delivery_tracking_point" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "delivery_id" uuid NOT NULL,
        "lat" double precision NOT NULL,
        "lng" double precision NOT NULL,
        "at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_pharmacy_delivery_tracking_point" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_delivery_tracking_delivery" FOREIGN KEY ("delivery_id") REFERENCES "pharmacy_delivery" ("id") ON DELETE CASCADE
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_delivery_tracking" ON "pharmacy_delivery_tracking_point" ("delivery_id", "at")`);

  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "pharmacy_delivery_tracking_point"`);
    await q.query(`DROP TABLE IF EXISTS "pharmacy_delivery"`);
  }
}
