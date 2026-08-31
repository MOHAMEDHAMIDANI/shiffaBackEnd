import { MigrationInterface, QueryRunner } from 'typeorm';

export class RISSchema1786908500000 implements MigrationInterface {
  transaction = false;

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Enum: destination_mode — add SHIFFA_RADIOLOGY + PAPER_REFERRAL
    await queryRunner.query(`
      ALTER TYPE "public"."ancillary_order_destination_mode_enum"
      ADD VALUE IF NOT EXISTS 'SHIFFA_RADIOLOGY';
    `);
    await queryRunner.query(`
      ALTER TYPE "public"."ancillary_order_destination_mode_enum"
      ADD VALUE IF NOT EXISTS 'PAPER_REFERRAL';
    `);

    // 2. Enum: mwl_sync_status (new)
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "public"."mwl_sync_status_enum" AS ENUM('PENDING', 'SYNCED', 'FAILED');
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);

    // 3. ancillary_order — new columns
    await queryRunner.query(`
      ALTER TABLE "ancillary_order"
        ADD COLUMN IF NOT EXISTS "ordering_clinic_id"              uuid,
        ADD COLUMN IF NOT EXISTS "ordering_clinic_patient_id"      uuid,
        ADD COLUMN IF NOT EXISTS "destination_clinic_id"           uuid,
        ADD COLUMN IF NOT EXISTS "external_referring_doctor_name"  varchar(200),
        ADD COLUMN IF NOT EXISTS "external_referring_clinic_name"  varchar(200),
        ADD COLUMN IF NOT EXISTS "paper_order_reference"           varchar(100),
        ADD COLUMN IF NOT EXISTS "mwl_sync_status"                 "public"."mwl_sync_status_enum" DEFAULT 'PENDING',
        ADD COLUMN IF NOT EXISTS "last_mwl_sync_at"                TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS "mwl_retry_count"                 int NOT NULL DEFAULT 0;
    `);

    // 4. radiology_result — versioning and archival columns, plus unique constraint
    await queryRunner.query(`
      ALTER TABLE "radiology_result"
        ADD COLUMN IF NOT EXISTS "version"              int NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS "parent_result_id"     uuid REFERENCES "radiology_result"("id") ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS "archived_document_id" uuid;
    `);

    // Prevent duplicate result rows for the same order (critical for webhook retries)
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_radiology_result_order" ON "radiology_result" ("order_id");
    `);

    // 5. New table: radiology_result_share
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "radiology_result_share" (
        "id"                   uuid NOT NULL DEFAULT uuid_generate_v4(),
        "result_id"            uuid NOT NULL REFERENCES "radiology_result"("id") ON DELETE CASCADE,
        "order_id"             uuid NOT NULL REFERENCES "ancillary_order"("id") ON DELETE CASCADE,
        "shared_with_clinic_id" uuid NOT NULL,
        "shared_with_user_id"  uuid,
        "shared_by_clinic_id"  uuid NOT NULL,
        "shared_at"            TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_radiology_result_share" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_result_share_clinic" UNIQUE ("result_id", "shared_with_clinic_id")
      );
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_share_with_clinic" ON "radiology_result_share" ("shared_with_clinic_id");`,
    );

    // 6. New table: report_template
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "report_template" (
        "id"              uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id"       uuid NOT NULL,
        "name"            varchar(200) NOT NULL,
        "modality_type"   varchar(50),
        "template_schema" jsonb NOT NULL DEFAULT '[]',
        "findings_base"   text NOT NULL,
        "impression_base" text,
        "is_active"       boolean NOT NULL DEFAULT true,
        "created_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at"      TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_report_template" PRIMARY KEY ("id")
      );
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_template_clinic" ON "report_template" ("clinic_id", "modality_type");`,
    );

    // 7. billing_price_list — modality extension
    await queryRunner.query(`
      ALTER TABLE "billing_price_list"
        ADD COLUMN IF NOT EXISTS "modality_type" varchar(50),
        ADD COLUMN IF NOT EXISTS "consumables"   jsonb;
    `);

    // 8. billing_invoice_item — idempotency key
    await queryRunner.query(`
      ALTER TABLE "billing_invoice_item"
        ADD COLUMN IF NOT EXISTS "source_type" varchar(50),
        ADD COLUMN IF NOT EXISTS "source_id"   uuid;
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_invoice_item_source"
        ON "billing_invoice_item" ("invoice_id", "source_type", "source_id")
        WHERE "source_id" IS NOT NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_invoice_item_source";`);
    await queryRunner.query(
      `ALTER TABLE "billing_invoice_item" DROP COLUMN IF EXISTS "source_id", DROP COLUMN IF EXISTS "source_type";`,
    );
    await queryRunner.query(
      `ALTER TABLE "billing_price_list" DROP COLUMN IF EXISTS "consumables", DROP COLUMN IF EXISTS "modality_type";`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "report_template";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "radiology_result_share";`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_radiology_result_order";`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result" DROP COLUMN IF EXISTS "archived_document_id", DROP COLUMN IF EXISTS "parent_result_id", DROP COLUMN IF EXISTS "version";`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" DROP COLUMN IF EXISTS "mwl_retry_count", DROP COLUMN IF EXISTS "last_mwl_sync_at", DROP COLUMN IF EXISTS "mwl_sync_status", DROP COLUMN IF EXISTS "paper_order_reference", DROP COLUMN IF EXISTS "external_referring_clinic_name", DROP COLUMN IF EXISTS "external_referring_doctor_name", DROP COLUMN IF EXISTS "destination_clinic_id", DROP COLUMN IF EXISTS "ordering_clinic_patient_id", DROP COLUMN IF EXISTS "ordering_clinic_id";`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."mwl_sync_status_enum";`,
    );
  }
}
