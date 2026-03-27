import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDoctorOrdreAndItemUnit1742666000000 implements MigrationInterface {
  name = 'AddDoctorOrdreAndItemUnit1742666000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Add ordreNumber to doctor table
    await queryRunner.query(`ALTER TABLE "doctor" ADD COLUMN IF NOT EXISTS "ordreNumber" character varying`);

    // 2. Create quantity_unit enum type if it doesn't exist
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "quantity_unit" AS ENUM ('boite', 'flacon', 'ampoule', 'sachet', 'tube', 'comprime', 'gelule', 'suppositoire', 'unite');
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);

    // 3. Add quantityUnit to prescription_item table
    await queryRunner.query(`ALTER TABLE "prescription_item" ADD COLUMN IF NOT EXISTS "quantityUnit" "quantity_unit" NOT NULL DEFAULT 'boite'`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "prescription_item" DROP COLUMN "quantityUnit"`);
    await queryRunner.query(`DROP TYPE "quantity_unit"`);
    await queryRunner.query(`ALTER TABLE "doctor" DROP COLUMN "ordreNumber"`);
  }
}
