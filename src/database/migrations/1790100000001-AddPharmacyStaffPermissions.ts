import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the pharmacy-module staff permissions (XpertPharm plan, step 01) to every
 * Postgres enum type backing `staff_permission` (clinic_staff and clinic_role
 * columns each have their own generated type). Types are discovered by looking
 * for an enum that already contains 'MANAGE_PHARMACY_STOCK'.
 */
export class AddPharmacyStaffPermissions1790100000001
  implements MigrationInterface
{
  name = 'AddPharmacyStaffPermissions1790100000001';

  private readonly values = [
    'PHARMACY_POS',
    'PHARMACY_CASH',
    'PHARMACY_PURCHASING',
    'PHARMACY_PRICING',
    'PHARMACY_CHIFA',
    'PHARMACY_CREDITS',
    'PHARMACY_INVENTORY',
    'PHARMACY_REPORTS',
    'PHARMACY_IMPORT',
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    const types: Array<{ typname: string }> = await queryRunner.query(`
      SELECT DISTINCT t.typname
      FROM pg_type t
      JOIN pg_enum e ON e.enumtypid = t.oid
      WHERE e.enumlabel = 'MANAGE_PHARMACY_STOCK'
    `);
    for (const { typname } of types) {
      for (const value of this.values) {
        await queryRunner.query(
          `ALTER TYPE "${typname}" ADD VALUE IF NOT EXISTS '${value}'`,
        );
      }
    }
  }

  public async down(): Promise<void> {
    // PostgreSQL does not support removing enum values safely.
  }
}
