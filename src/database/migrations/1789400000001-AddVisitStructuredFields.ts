import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVisitStructuredFields1789400000001
  implements MigrationInterface
{
  name = 'AddVisitStructuredFields1789400000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Extend visit table with structured fields
    await queryRunner.query(`
      ALTER TABLE "visit"
        ADD COLUMN IF NOT EXISTS "structured_diagnosis" jsonb DEFAULT '[]',
        ADD COLUMN IF NOT EXISTS "chronic_conditions" jsonb DEFAULT '[]';
    `);

    // 2. Create visit_letter table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "visit_letter" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "visit_id" uuid NOT NULL,
        "patient_id" uuid NOT NULL,
        "doctor_id" uuid,
        "catalog_item_id" uuid,
        "category" character varying(50),
        "title" character varying(255) NOT NULL,
        "body" text NOT NULL,
        "variables" jsonb DEFAULT '{}',
        "qr_token" character varying(100),
        "include_in_report" boolean NOT NULL DEFAULT true,
        "created_by_id" uuid,
        "updated_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_visit_letter" PRIMARY KEY ("id"),
        CONSTRAINT "FK_visit_letter_visit" FOREIGN KEY ("visit_id") REFERENCES "visit"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_visit_letter_patient" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE CASCADE
      );
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_visit_letter_clinic_visit" ON "visit_letter" ("clinic_id", "visit_id");`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_visit_letter_clinic_patient" ON "visit_letter" ("clinic_id", "patient_id");`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_visit_letter_visit_id" ON "visit_letter" ("visit_id");`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_visit_letter_qr_token" ON "visit_letter" ("qr_token");`,
    );

    // 3. Extend ancillary_order table
    await queryRunner.query(`
      ALTER TABLE "ancillary_order"
        ADD COLUMN IF NOT EXISTS "catalog_item_id" uuid,
        ADD COLUMN IF NOT EXISTS "qr_token" character varying(100),
        ADD COLUMN IF NOT EXISTS "include_in_report" boolean NOT NULL DEFAULT true;
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ancillary_order_catalog_item_id" ON "ancillary_order" ("catalog_item_id");`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ancillary_order_qr_token" ON "ancillary_order" ("qr_token");`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "visit_letter";`);
    await queryRunner.query(`
      ALTER TABLE "visit"
        DROP COLUMN IF EXISTS "chronic_conditions",
        DROP COLUMN IF EXISTS "structured_diagnosis";
    `);
    await queryRunner.query(`
      ALTER TABLE "ancillary_order"
        DROP COLUMN IF EXISTS "include_in_report",
        DROP COLUMN IF EXISTS "qr_token",
        DROP COLUMN IF EXISTS "catalog_item_id";
    `);
  }
}
