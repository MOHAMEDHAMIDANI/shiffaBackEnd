import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Pictures of a specialty record's 3D charts (body spot, joints, eye / ear marks),
 * taken in fixed views when the record is saved, printed in its PDF. Encrypted
 * like the record's data; one JPEG/PNG data URL per chart field.
 */
export class SpecialtyChartImages1791800000005 implements MigrationInterface {
  name = 'SpecialtyChartImages1791800000005';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE specialty_record ADD COLUMN IF NOT EXISTS chart_images text NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE specialty_record DROP COLUMN IF EXISTS chart_images`);
  }
}
