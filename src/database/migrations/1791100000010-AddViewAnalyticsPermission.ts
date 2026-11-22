import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Staff permission VIEW_ANALYTICS (statistics of the current facility).
 * Added to every Postgres enum backing staff permissions, found through an
 * existing value. Runs in the global transaction: the value is not used here.
 */
export class AddViewAnalyticsPermission1791100000010 implements MigrationInterface {
  name = 'AddViewAnalyticsPermission1791100000010';

  public async up(q: QueryRunner): Promise<void> {
    const types: Array<{ typname: string }> = await q.query(`
      SELECT DISTINCT t.typname FROM pg_type t
      JOIN pg_enum e ON e.enumtypid = t.oid
      WHERE e.enumlabel = 'MANAGE_STAFF'
    `);
    for (const { typname } of types) {
      await q.query(`ALTER TYPE "${typname}" ADD VALUE IF NOT EXISTS 'VIEW_ANALYTICS'`);
    }
  }

  public async down(): Promise<void> {
    // Postgres cannot drop enum values safely.
  }
}
