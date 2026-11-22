import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hospital phase 1C — tickets per service (hospitals have no appointments):
 *  - department (service) opening hours; empty = follows the branch hours
 *  - queue_session.service_id + owner_type 'SERVICE', one session per service and day
 *  - owner_type restricted to the known values (NOT VALID: old rows are not re-checked)
 */
export class ServiceQueues1791500000003 implements MigrationInterface {
  name = 'ServiceQueues1791500000003';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE department ADD COLUMN IF NOT EXISTS open_days jsonb NULL`);
    await q.query(`ALTER TABLE department ADD COLUMN IF NOT EXISTS opening_time varchar(8) NULL`);
    await q.query(`ALTER TABLE department ADD COLUMN IF NOT EXISTS closing_time varchar(8) NULL`);

    await q.query(`ALTER TABLE queue_session ADD COLUMN IF NOT EXISTS service_id uuid NULL`);
    await q.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_queue_session_service') THEN
          ALTER TABLE queue_session ADD CONSTRAINT fk_queue_session_service
            FOREIGN KEY (service_id) REFERENCES department(id) ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_queue_session_owner_type') THEN
          ALTER TABLE queue_session ADD CONSTRAINT ck_queue_session_owner_type
            CHECK (owner_type IN ('DOCTOR', 'BRANCH', 'DEPARTMENT', 'SERVICE')) NOT VALID;
        END IF;
      END $$`);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_queue_session_service_day
        ON queue_session (service_id, date) WHERE owner_type = 'SERVICE'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS uq_queue_session_service_day`);
    await q.query(`ALTER TABLE queue_session DROP CONSTRAINT IF EXISTS ck_queue_session_owner_type`);
    await q.query(`ALTER TABLE queue_session DROP CONSTRAINT IF EXISTS fk_queue_session_service`);
    await q.query(`ALTER TABLE queue_session DROP COLUMN IF EXISTS service_id`);
    await q.query(`ALTER TABLE department DROP COLUMN IF EXISTS open_days`);
    await q.query(`ALTER TABLE department DROP COLUMN IF EXISTS opening_time`);
    await q.query(`ALTER TABLE department DROP COLUMN IF EXISTS closing_time`);
  }
}
