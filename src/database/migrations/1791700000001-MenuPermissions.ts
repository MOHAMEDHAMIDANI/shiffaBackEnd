import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * One staff permission per facility menu item: doctors pages (MANAGE_DOCTORS) and the lab's
 * quality control, home visits and catalogue. Only adds enum values (they are not used in
 * this migration: boot runs all pending migrations in one transaction). Staff who had the
 * broader permission keep the access (PERMISSION_COVERED_BY in staff-permission-catalog.ts).
 */
export class MenuPermissions1791700000001 implements MigrationInterface {
  name = 'MenuPermissions1791700000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const values = ['MANAGE_DOCTORS', 'LAB_QUALITY', 'LAB_HOME_VISITS', 'LAB_CATALOG'];
    for (const type of ['clinic_staff_permissions_enum', 'clinic_role_permissions_enum']) {
      for (const v of values) {
        await queryRunner.query(`
          DO $$
          BEGIN
            IF EXISTS (SELECT 1 FROM pg_type WHERE typname = '${type}') THEN
              ALTER TYPE "${type}" ADD VALUE IF NOT EXISTS '${v}';
            END IF;
          END $$;
        `);
      }
    }
  }

  public async down(): Promise<void> {
    // PostgreSQL cannot remove enum values safely.
  }
}
