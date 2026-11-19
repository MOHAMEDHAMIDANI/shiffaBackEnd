import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Per-branch scheduling mode.
 *
 *  PER_DOCTOR (default, existing behaviour): every doctor has his own queue
 *    session and appointment book.
 *  SHARED: one queue + one appointment book for the whole branch. Tickets and
 *    appointments are unassigned; the doctor who calls / starts the patient
 *    takes it (queue_ticket.assigned_doctor_id, appointment.doctor_id).
 *
 * Existing rows are untouched: every branch starts as PER_DOCTOR.
 */
export class BranchSchedulingMode1791300000001 implements MigrationInterface {
  name = 'BranchSchedulingMode1791300000001';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      DO $$ BEGIN
        CREATE TYPE branch_scheduling_mode AS ENUM ('PER_DOCTOR', 'SHARED');
      EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
    await q.query(`
      ALTER TABLE clinic_branch
        ADD COLUMN IF NOT EXISTS scheduling_mode branch_scheduling_mode NOT NULL DEFAULT 'PER_DOCTOR'`);

    // Doctor who took a ticket of a shared (branch) queue.
    await q.query(`
      ALTER TABLE queue_ticket
        ADD COLUMN IF NOT EXISTS assigned_doctor_id uuid NULL
        REFERENCES doctor(id) ON DELETE SET NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_queue_ticket_assigned_doctor ON queue_ticket (assigned_doctor_id)`);

    // One shared session per branch and day.
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_queue_session_branch_shared
        ON queue_session (branch_id, date) WHERE owner_type = 'BRANCH'`);

    // Appointments point at their patient record (guests / staff bookings
    // only had a typed name + phone, so the doctor could not open a consultation).
    await q.query(`
      ALTER TABLE appointment
        ADD COLUMN IF NOT EXISTS patient_id uuid NULL
        REFERENCES patient(id) ON DELETE SET NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_appointment_patient ON appointment (patient_id)`);

    // One branch-level appointment day per branch and date (doctor_id NULL rows
    // are not covered by the existing (doctor, clinic, branch, date) unique).
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_appointment_day_branch_shared
        ON appointment_day (clinic_id, branch_id, date) WHERE doctor_id IS NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS uq_appointment_day_branch_shared`);
    await q.query(`DROP INDEX IF EXISTS idx_appointment_patient`);
    await q.query(`ALTER TABLE appointment DROP COLUMN IF EXISTS patient_id`);
    await q.query(`DROP INDEX IF EXISTS uq_queue_session_branch_shared`);
    await q.query(`DROP INDEX IF EXISTS idx_queue_ticket_assigned_doctor`);
    await q.query(`ALTER TABLE queue_ticket DROP COLUMN IF EXISTS assigned_doctor_id`);
    await q.query(`ALTER TABLE clinic_branch DROP COLUMN IF EXISTS scheduling_mode`);
    await q.query(`DROP TYPE IF EXISTS branch_scheduling_mode`);
  }
}
