import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPrescriptionPrintConfig1784600000000
  implements MigrationInterface
{
  name = 'AddPrescriptionPrintConfig1784600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── Table 1: per-doctor print config ────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "prescription_print_config" (
        "id"         uuid NOT NULL DEFAULT gen_random_uuid(),
        "doctorId"  varchar NOT NULL,
        "clinicId"  varchar,
        "isActive"  boolean NOT NULL DEFAULT true,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_prescription_print_config" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_prescription_print_config_doctor" UNIQUE ("doctorId")
      )
    `);

    // ── Table 2: per-field visibility rows ───────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "prescription_print_config_field" (
        "id"         uuid NOT NULL DEFAULT gen_random_uuid(),
        "configId"  uuid NOT NULL,
        "fieldKey"  varchar(64) NOT NULL,
        "isVisible" boolean NOT NULL DEFAULT true,
        CONSTRAINT "PK_prescription_print_config_field" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_print_config_field_key" UNIQUE ("configId", "fieldKey"),
        CONSTRAINT "FK_print_config_field_config"
          FOREIGN KEY ("configId")
          REFERENCES "prescription_print_config"("id")
          ON DELETE CASCADE
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "prescription_print_config_field"`,
    );
    await queryRunner.query(
      `DROP TABLE IF EXISTS "prescription_print_config"`,
    );
  }
}
