import { MigrationInterface, QueryRunner } from 'typeorm';

/** Messages broadcast by platform admins (admin portal > Announcements). */
export class Announcements1791400000005 implements MigrationInterface {
  name = 'Announcements1791400000005';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS announcement (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        title varchar(200) NOT NULL,
        body text NOT NULL,
        audience varchar(20) NOT NULL,
        facility_type varchar(20) NULL,
        clinic_id uuid NULL,
        link varchar(300) NULL,
        channels text[] NOT NULL DEFAULT '{IN_APP}',
        status varchar(12) NOT NULL DEFAULT 'SENDING',
        recipient_count int NOT NULL DEFAULT 0,
        sent_count int NOT NULL DEFAULT 0,
        error text NULL,
        created_by_id uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        completed_at timestamptz NULL
      )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_announcement_created ON announcement (created_at)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS announcement`);
  }
}
