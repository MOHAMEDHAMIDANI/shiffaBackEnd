import { MigrationInterface, QueryRunner } from 'typeorm';

/** Clinic / hospital stock: locations (main store + service / ward stores), reorder quantity. */
export class StockLocations1791700000006 implements MigrationInterface {
  name = 'StockLocations1791700000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS stock_location (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        clinic_id uuid NOT NULL,
        branch_id uuid NOT NULL,
        name varchar(120) NOT NULL,
        kind varchar(10) NOT NULL DEFAULT 'SERVICE',
        service_id uuid NULL,
        ward_id uuid NULL,
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_stock_location_branch" ON stock_location (branch_id)`);
    for (const t of ['clinic_stock', 'clinic_medication_stock']) {
      await queryRunner.query(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS location_id uuid NULL`);
      await queryRunner.query(`ALTER TABLE ${t} ADD COLUMN IF NOT EXISTS reorder_qty int NULL`);
      await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_${t}_location" ON ${t} (location_id)`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const t of ['clinic_stock', 'clinic_medication_stock']) {
      await queryRunner.query(`ALTER TABLE ${t} DROP COLUMN IF EXISTS location_id`);
      await queryRunner.query(`ALTER TABLE ${t} DROP COLUMN IF EXISTS reorder_qty`);
    }
    await queryRunner.query(`DROP TABLE IF EXISTS stock_location`);
  }
}
