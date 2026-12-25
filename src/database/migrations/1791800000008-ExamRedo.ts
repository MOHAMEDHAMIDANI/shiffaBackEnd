import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Redoing an imaging exam. After the result was sent, a redo is a new exam linked to the
 * first (repeat_of_order_id); before that, the replaced images stay on the study row
 * (superseded_at). Images that arrive for an exam already sent wait for a staff decision
 * (review_state PENDING, then RESOLVED) and may repeat the UID of the study already there.
 */
export class ExamRedo1791800000008 implements MigrationInterface {
  name = 'ExamRedo1791800000008';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE ancillary_order
        ADD COLUMN IF NOT EXISTS repeat_of_order_id uuid NULL REFERENCES ancillary_order(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS repeat_reason varchar(500) NULL
    `);
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_ancillary_order_repeat_of ON ancillary_order (repeat_of_order_id) WHERE repeat_of_order_id IS NOT NULL`,
    );
    await q.query(`
      ALTER TABLE imaging_study
        ADD COLUMN IF NOT EXISTS superseded_at timestamptz NULL,
        ADD COLUMN IF NOT EXISTS superseded_reason varchar(500) NULL,
        ADD COLUMN IF NOT EXISTS review_state varchar(20) NULL
    `);
    await q.query(`DROP INDEX IF EXISTS "UQ_imaging_study_uid"`);
    await q.query(`
      CREATE UNIQUE INDEX "UQ_imaging_study_uid" ON imaging_study (clinic_id, study_instance_uid)
      WHERE study_instance_uid IS NOT NULL AND superseded_at IS NULL AND review_state IS NULL
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_imaging_study_uid_pending" ON imaging_study (clinic_id, study_instance_uid)
      WHERE study_instance_uid IS NOT NULL AND review_state = 'PENDING'
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "UQ_imaging_study_uid_pending"`);
    // Not unique again: a study may now legitimately have several rows, and none is deleted here.
    await q.query(`DROP INDEX IF EXISTS "UQ_imaging_study_uid"`);
    await q.query(`CREATE INDEX "UQ_imaging_study_uid" ON imaging_study (clinic_id, study_instance_uid)`);
    await q.query(
      `ALTER TABLE imaging_study DROP COLUMN IF EXISTS review_state, DROP COLUMN IF EXISTS superseded_reason, DROP COLUMN IF EXISTS superseded_at`,
    );
    await q.query(`DROP INDEX IF EXISTS idx_ancillary_order_repeat_of`);
    await q.query(`ALTER TABLE ancillary_order DROP COLUMN IF EXISTS repeat_reason, DROP COLUMN IF EXISTS repeat_of_order_id`);
  }
}
