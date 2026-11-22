import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Platform-level account suspension (admin portal). Kept apart from
 * user.isActive, which clinics use when they deactivate a staff member.
 */
export class UserSuspension1791400000003 implements MigrationInterface {
  name = 'UserSuspension1791400000003';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "user"
        ADD COLUMN IF NOT EXISTS suspended_at timestamptz NULL,
        ADD COLUMN IF NOT EXISTS suspension_reason text NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "user"
        DROP COLUMN IF EXISTS suspension_reason,
        DROP COLUMN IF EXISTS suspended_at`);
  }
}
