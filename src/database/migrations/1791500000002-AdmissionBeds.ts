import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hospital phase 1B — an inpatient stay holds a real bed:
 *  - inpatient_admission.bed_id / service_id
 *  - at most ONE open assignment per bed (unique partial index), so two
 *    admissions can never take the same bed.
 */
export class AdmissionBeds1791500000002 implements MigrationInterface {
  name = 'AdmissionBeds1791500000002';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE inpatient_admission ADD COLUMN IF NOT EXISTS bed_id uuid NULL`);
    await q.query(`ALTER TABLE inpatient_admission ADD COLUMN IF NOT EXISTS service_id uuid NULL`);
    await q.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_inpatient_admission_bed') THEN
          ALTER TABLE inpatient_admission ADD CONSTRAINT fk_inpatient_admission_bed
            FOREIGN KEY (bed_id) REFERENCES bed(id) ON DELETE SET NULL;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_inpatient_admission_service') THEN
          ALTER TABLE inpatient_admission ADD CONSTRAINT fk_inpatient_admission_service
            FOREIGN KEY (service_id) REFERENCES department(id) ON DELETE SET NULL;
        END IF;
      END $$`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_inpatient_admission_bed ON inpatient_admission (bed_id)`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_inpatient_admission_service ON inpatient_admission (service_id)`);

    // Old data may hold several open assignments for one bed: keep the newest.
    await q.query(`
      UPDATE bed_assignment a SET discharge_date = now()
       WHERE a.discharge_date IS NULL
         AND EXISTS (SELECT 1 FROM bed_assignment b
                      WHERE b.bed_id = a.bed_id AND b.discharge_date IS NULL
                        AND (b.admission_date, b.id) > (a.admission_date, a.id))`);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_bed_assignment_open
        ON bed_assignment (bed_id) WHERE discharge_date IS NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS uq_bed_assignment_open`);
    await q.query(`ALTER TABLE inpatient_admission DROP CONSTRAINT IF EXISTS fk_inpatient_admission_bed`);
    await q.query(`ALTER TABLE inpatient_admission DROP CONSTRAINT IF EXISTS fk_inpatient_admission_service`);
    await q.query(`DROP INDEX IF EXISTS idx_inpatient_admission_bed`);
    await q.query(`DROP INDEX IF EXISTS idx_inpatient_admission_service`);
    await q.query(`ALTER TABLE inpatient_admission DROP COLUMN IF EXISTS bed_id`);
    await q.query(`ALTER TABLE inpatient_admission DROP COLUMN IF EXISTS service_id`);
  }
}
