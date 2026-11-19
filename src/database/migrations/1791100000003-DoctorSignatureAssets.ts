import { MigrationInterface, QueryRunner } from 'typeorm';

/** RIS v2 phase 2: doctor's signature and stamp images (private storage keys). */
export class DoctorSignatureAssets1791100000003 implements MigrationInterface {
  name = 'DoctorSignatureAssets1791100000003';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "doctor" ADD COLUMN IF NOT EXISTS "signature_image_key" varchar(300)`);
    await q.query(`ALTER TABLE "doctor" ADD COLUMN IF NOT EXISTS "stamp_image_key" varchar(300)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "doctor" DROP COLUMN IF EXISTS "stamp_image_key"`);
    await q.query(`ALTER TABLE "doctor" DROP COLUMN IF EXISTS "signature_image_key"`);
  }
}
