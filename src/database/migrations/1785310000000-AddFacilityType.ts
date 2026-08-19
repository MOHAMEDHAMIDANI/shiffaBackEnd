import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFacilityType1785310000000 implements MigrationInterface {
  name = 'AddFacilityType1785310000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const enumExists = await queryRunner.query(
      `SELECT 1 FROM pg_type WHERE typname = 'facility_type_enum'`,
    );
    if (!enumExists || enumExists.length === 0) {
      await queryRunner.query(`
                CREATE TYPE "public"."facility_type_enum" AS ENUM(
                    'CLINIC',
                    'PHARMACY',
                    'LABORATORY',
                    'RADIOLOGY',
                    'HOSPITAL'
                )
            `);
    }

    const col1Exists = await queryRunner.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name='clinic' AND column_name='facility_type'`,
    );
    if (!col1Exists || col1Exists.length === 0) {
      await queryRunner.query(`
                ALTER TABLE "clinic"
                ADD COLUMN "facility_type" "public"."facility_type_enum"
                NOT NULL DEFAULT 'CLINIC'
            `);
    }

    const col2Exists = await queryRunner.query(
      `SELECT column_name FROM information_schema.columns WHERE table_name='clinic' AND column_name='facility_config'`,
    );
    if (!col2Exists || col2Exists.length === 0) {
      await queryRunner.query(`
                ALTER TABLE "clinic"
                ADD COLUMN "facility_config" jsonb
            `);
    }

    const idxExists = await queryRunner.query(
      `SELECT indexname FROM pg_indexes WHERE tablename='clinic' AND indexname='IDX_clinic_facility_type'`,
    );
    if (!idxExists || idxExists.length === 0) {
      await queryRunner.query(`
                CREATE INDEX "IDX_clinic_facility_type" ON "clinic" ("facility_type")
            `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_clinic_facility_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic" DROP COLUMN IF EXISTS "facility_config"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic" DROP COLUMN IF EXISTS "facility_type"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."facility_type_enum"`,
    );
  }
}
