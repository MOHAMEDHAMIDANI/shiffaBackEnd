import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phones that receive push notifications from the Shiffa mobile app (Expo push tokens). */
export class PushDevices1791600000016 implements MigrationInterface {
  name = 'PushDevices1791600000016';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS push_device (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        token varchar(255) NOT NULL,
        platform varchar(16) NOT NULL DEFAULT 'android',
        created_at timestamptz NOT NULL DEFAULT now(),
        last_seen_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_push_device_token UNIQUE (token)
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_push_device_user ON push_device (user_id)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS push_device`);
  }
}
