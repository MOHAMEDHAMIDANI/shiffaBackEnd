import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LIS phases B3/B4:
 *  - lab_home_visit: patient requests a sample taken at home (when the lab
 *    turns it on); the lab assigns a collector and a slot.
 *  - lab_qc_material / lab_qc_run: internal quality control (Levey-Jennings,
 *    Westgard). A rejected run blocks technical validation of that test.
 *  - lab_instrument / lab_instrument_code: analyzers connected through the
 *    Shiffa gateway (ASTM / HL7); results arrive unvalidated.
 */
export class LisHomeQcInstruments1791600000009 implements MigrationInterface {
  name = 'LisHomeQcInstruments1791600000009';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS lab_home_visit (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        clinic_id uuid NOT NULL REFERENCES clinic(id) ON DELETE CASCADE,
        branch_id uuid NULL,
        patient_id uuid NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
        requested_by_user_id uuid NOT NULL,
        address text NOT NULL,
        phone text NULL,
        wilaya varchar(60) NULL,
        preferred_date date NOT NULL,
        preferred_slot varchar(10) NOT NULL DEFAULT 'MORNING',
        note text NULL,
        prescription_document_id uuid NULL,
        status varchar(12) NOT NULL DEFAULT 'REQUESTED',
        scheduled_at timestamptz NULL,
        collector_user_id uuid NULL,
        order_id uuid NULL,
        cancel_reason varchar(300) NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_home_visit_status CHECK (status IN ('REQUESTED', 'SCHEDULED', 'DONE', 'CANCELLED')),
        CONSTRAINT ck_home_visit_slot CHECK (preferred_slot IN ('MORNING', 'AFTERNOON'))
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_home_visit_lab ON lab_home_visit (clinic_id, status, preferred_date)`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_home_visit_patient ON lab_home_visit (patient_id)`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS lab_qc_material (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        clinic_id uuid NOT NULL REFERENCES clinic(id) ON DELETE CASCADE,
        test_id uuid NOT NULL REFERENCES lab_test(id) ON DELETE CASCADE,
        name varchar(120) NOT NULL,
        level varchar(10) NOT NULL DEFAULT 'NORMAL',
        lot varchar(60) NULL,
        target_mean numeric(14,4) NOT NULL,
        target_sd numeric(14,4) NOT NULL,
        expires_on date NULL,
        active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_qc_level CHECK (level IN ('LOW', 'NORMAL', 'HIGH')),
        CONSTRAINT ck_qc_sd CHECK (target_sd > 0)
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS lab_qc_run (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        material_id uuid NOT NULL REFERENCES lab_qc_material(id) ON DELETE CASCADE,
        value numeric(14,4) NOT NULL,
        z numeric(8,3) NOT NULL,
        rules text[] NOT NULL DEFAULT '{}',
        rejected boolean NOT NULL DEFAULT false,
        comment varchar(500) NULL,
        entered_by uuid NULL,
        run_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_qc_run_material ON lab_qc_run (material_id, run_at)`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS lab_instrument (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        clinic_id uuid NOT NULL REFERENCES clinic(id) ON DELETE CASCADE,
        name varchar(120) NOT NULL,
        protocol varchar(8) NOT NULL DEFAULT 'ASTM',
        key_hash varchar(64) NOT NULL,
        active boolean NOT NULL DEFAULT true,
        last_seen_at timestamptz NULL,
        last_error varchar(300) NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_instrument_protocol CHECK (protocol IN ('ASTM', 'HL7'))
      )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_instrument_key ON lab_instrument (key_hash)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS lab_instrument_code (
        instrument_id uuid NOT NULL REFERENCES lab_instrument(id) ON DELETE CASCADE,
        instrument_code varchar(40) NOT NULL,
        test_id uuid NOT NULL REFERENCES lab_test(id) ON DELETE CASCADE,
        factor numeric(12,6) NOT NULL DEFAULT 1,
        PRIMARY KEY (instrument_id, instrument_code)
      )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of ['lab_instrument_code', 'lab_instrument', 'lab_qc_run', 'lab_qc_material', 'lab_home_visit']) {
      await q.query(`DROP TABLE IF EXISTS ${t}`);
    }
  }
}
