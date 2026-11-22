import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hospital phase 1D — the second mark on a prescription:
 *  - clinic.stamp_image_key: the facility stamp image (private bucket)
 *  - prescription.service_id: the hospital service the prescription was written in
 */
export class FacilityStamp1791500000004 implements MigrationInterface {
  name = 'FacilityStamp1791500000004';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE clinic ADD COLUMN IF NOT EXISTS stamp_image_key varchar(300) NULL`);
    await q.query(`ALTER TABLE prescription ADD COLUMN IF NOT EXISTS service_id uuid NULL`);
    await q.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_prescription_service') THEN
          ALTER TABLE prescription ADD CONSTRAINT fk_prescription_service
            FOREIGN KEY (service_id) REFERENCES department(id) ON DELETE SET NULL;
        END IF;
      END $$`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE prescription DROP CONSTRAINT IF EXISTS fk_prescription_service`);
    await q.query(`ALTER TABLE prescription DROP COLUMN IF EXISTS service_id`);
    await q.query(`ALTER TABLE clinic DROP COLUMN IF EXISTS stamp_image_key`);
  }
}
