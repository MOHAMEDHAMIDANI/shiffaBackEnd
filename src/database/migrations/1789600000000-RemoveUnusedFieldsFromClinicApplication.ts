import { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveUnusedFieldsFromClinicApplication1789600000000
  implements MigrationInterface
{
  name = 'RemoveUnusedFieldsFromClinicApplication1789600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "clinic_applications"
        DROP COLUMN IF EXISTS "foundedYear",
        DROP COLUMN IF EXISTS "capacity",
        DROP COLUMN IF EXISTS "contactName",
        DROP COLUMN IF EXISTS "specialties";
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "clinic_applications"
        ADD COLUMN IF NOT EXISTS "foundedYear" int,
        ADD COLUMN IF NOT EXISTS "capacity" int,
        ADD COLUMN IF NOT EXISTS "contactName" varchar(255),
        ADD COLUMN IF NOT EXISTS "specialties" text[] DEFAULT '{}';
    `);
  }
}
