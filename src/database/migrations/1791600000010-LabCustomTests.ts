import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A laboratory can create its own tests (code, unit, reference ranges) next to the shared
 * master catalog: lab_test.clinic_id (NULL = shared master test). Codes stay unique among
 * master tests and within one lab.
 */
export class LabCustomTests1791600000010 implements MigrationInterface {
  name = 'LabCustomTests1791600000010';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE lab_test ADD COLUMN IF NOT EXISTS clinic_id uuid NULL REFERENCES clinic(id) ON DELETE CASCADE`);
    await q.query(`ALTER TABLE lab_test DROP CONSTRAINT IF EXISTS lab_test_code_key`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_lab_test_master_code ON lab_test (code) WHERE clinic_id IS NULL`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_lab_test_clinic_code ON lab_test (clinic_id, code) WHERE clinic_id IS NOT NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_lab_test_clinic ON lab_test (clinic_id)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DELETE FROM lab_test WHERE clinic_id IS NOT NULL`);
    await q.query(`DROP INDEX IF EXISTS idx_lab_test_clinic`);
    await q.query(`DROP INDEX IF EXISTS uq_lab_test_clinic_code`);
    await q.query(`DROP INDEX IF EXISTS uq_lab_test_master_code`);
    await q.query(`ALTER TABLE lab_test ADD CONSTRAINT lab_test_code_key UNIQUE (code)`);
    await q.query(`ALTER TABLE lab_test DROP COLUMN IF EXISTS clinic_id`);
  }
}
