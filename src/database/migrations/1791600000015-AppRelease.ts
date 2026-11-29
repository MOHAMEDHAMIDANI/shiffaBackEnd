import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Mobile app builds offered for download on the site (Android APK, no app stores).
 * The newest active row is what /public/app/latest returns.
 */
export class AppRelease1791600000015 implements MigrationInterface {
  name = 'AppRelease1791600000015';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS app_release (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        platform varchar(16) NOT NULL DEFAULT 'android',
        version_name varchar(32) NOT NULL,
        version_code int NOT NULL,
        min_supported_version_code int NOT NULL DEFAULT 0,
        notes jsonb NOT NULL DEFAULT '{}'::jsonb,
        file_key varchar(255) NOT NULL,
        size_bytes bigint NOT NULL,
        sha256 varchar(64) NOT NULL,
        is_active boolean NOT NULL DEFAULT true,
        download_count int NOT NULL DEFAULT 0,
        created_by uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_app_release_version UNIQUE (platform, version_code)
      )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_app_release_platform ON app_release (platform, is_active, version_code)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS app_release`);
  }
}
