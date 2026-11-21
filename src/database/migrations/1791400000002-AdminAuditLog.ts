import { MigrationInterface, QueryRunner } from 'typeorm';

/** Trail of what platform admins did through /admin (and whose 360 view they opened). */
export class AdminAuditLog1791400000002 implements MigrationInterface {
  name = 'AdminAuditLog1791400000002';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS admin_audit_log (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_id uuid NULL,
        actor_role varchar(30) NULL,
        action varchar(160) NOT NULL,
        target_type varchar(40) NULL,
        target_id varchar(64) NULL,
        details jsonb NULL,
        status_code int NULL,
        ip varchar(64) NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_log (created_at)`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_admin_audit_actor ON admin_audit_log (actor_id, created_at)`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_admin_audit_target ON admin_audit_log (target_type, target_id)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS admin_audit_log`);
  }
}
