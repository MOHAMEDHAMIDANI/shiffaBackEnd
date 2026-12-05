import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A doctor's saved favorites for a specialty record type ("myopia follow-up",
 * "normal antenatal visit"…): values that fill the form in one click.
 */
export class SpecialtyPresets1791800000003 implements MigrationInterface {
  name = 'SpecialtyPresets1791800000003';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS specialty_preset (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        user_id uuid NOT NULL,
        record_type varchar(40) NOT NULL,
        name varchar(80) NOT NULL,
        data text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_specialty_preset_user ON specialty_preset (user_id, record_type)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS specialty_preset`);
  }
}
