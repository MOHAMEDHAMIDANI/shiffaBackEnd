import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Labs work like radiology centers: the LAB (not a doctor) owns bookings.
 *  - lab_hours: sampling hours per weekday + how many patients at the same time.
 *  - Lab branches go back to the doctor book (PER_DOCTOR, no shared queue): the shared-book
 *    approach of 1791700000004 is dropped. Only non-encrypted columns are touched.
 */
export class LabBooking1791700000007 implements MigrationInterface {
  name = 'LabBooking1791700000007';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS lab_hours (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        clinic_id uuid NOT NULL,
        day_of_week smallint NOT NULL,
        open_time varchar(5) NOT NULL,
        close_time varchar(5) NOT NULL,
        slot_minutes int NOT NULL DEFAULT 15,
        parallel_capacity int NOT NULL DEFAULT 2,
        created_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_lab_hours_clinic" ON lab_hours (clinic_id, day_of_week)`);
    await queryRunner.query(`
      UPDATE clinic_branch b
         SET scheduling_mode = 'PER_DOCTOR',
             "branchQueueSettings" = (COALESCE(b."branchQueueSettings"::jsonb, '{}'::jsonb) - 'useSharedQueue')::json
        FROM clinic c
       WHERE c.id = b.clinic_id AND c.facility_type = 'LABORATORY' AND b.scheduling_mode = 'SHARED'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS lab_hours`);
  }
}
