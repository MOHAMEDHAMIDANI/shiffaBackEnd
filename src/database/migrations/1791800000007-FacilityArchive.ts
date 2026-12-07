import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Closing (archiving) a branch or a whole facility instead of deleting it.
 * Medical history keeps pointing at the branch; it is only hidden (isActive =
 * false) and can be reopened for 90 days. close_snapshot remembers what the
 * closing switched off (doctor links, staff links, paused series, blocked
 * slots) so reopening puts exactly that back.
 */
export class FacilityArchive1791800000007 implements MigrationInterface {
  name = 'FacilityArchive1791800000007';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE clinic_branch
        ADD COLUMN IF NOT EXISTS closed_at timestamptz NULL,
        ADD COLUMN IF NOT EXISTS closed_by uuid NULL,
        ADD COLUMN IF NOT EXISTS close_reason varchar(300) NULL,
        ADD COLUMN IF NOT EXISTS close_snapshot jsonb NULL
    `);
    await q.query(`
      ALTER TABLE clinic
        ADD COLUMN IF NOT EXISTS closed_at timestamptz NULL,
        ADD COLUMN IF NOT EXISTS closed_by uuid NULL,
        ADD COLUMN IF NOT EXISTS close_reason varchar(300) NULL
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_clinic_branch_closed ON clinic_branch (clinic_id) WHERE closed_at IS NOT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS idx_clinic_branch_closed`);
    await q.query(`ALTER TABLE clinic DROP COLUMN IF EXISTS close_reason, DROP COLUMN IF EXISTS closed_by, DROP COLUMN IF EXISTS closed_at`);
    await q.query(
      `ALTER TABLE clinic_branch DROP COLUMN IF EXISTS close_snapshot, DROP COLUMN IF EXISTS close_reason, DROP COLUMN IF EXISTS closed_by, DROP COLUMN IF EXISTS closed_at`,
    );
  }
}
