import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Carnet de santé (phase A2). Codes, dates and numbers are plain (queried by
 * the reminder cron and the charts); free text is encrypted by the entities.
 *  - vaccine / vaccine_schedule_dose: catalog + national calendar (seeded by
 *    BookletSeedService, editable data)
 *  - patient_immunization, growth_measurement, patient_condition,
 *    patient_screening, pregnancy: the booklet itself; `verified` = recorded
 *    by a doctor, otherwise declared by the patient / family
 *  - who_growth_lms: WHO growth standards (imported from the official files)
 *  - booklet_share / booklet_sticker: time-limited share codes and the QR
 *    sticker stuck in the paper booklet
 *  - booklet_reminder_sent: one reminder per (patient, key)
 */
export class Booklet1791600000007 implements MigrationInterface {
  name = 'Booklet1791600000007';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS vaccine (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(30) NOT NULL UNIQUE,
        name_fr varchar(160) NOT NULL,
        name_en varchar(160) NULL,
        name_ar varchar(160) NULL,
        diseases text[] NOT NULL DEFAULT '{}',
        is_national boolean NOT NULL DEFAULT false,
        active boolean NOT NULL DEFAULT true,
        sort int NOT NULL DEFAULT 0
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS vaccine_schedule_dose (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        schedule_code varchar(20) NOT NULL DEFAULT 'DZ_PEV',
        code varchar(40) NOT NULL,
        vaccine_id uuid NOT NULL REFERENCES vaccine(id) ON DELETE CASCADE,
        dose_label varchar(60) NOT NULL,
        age_days int NOT NULL,
        age_max_days int NULL,
        sex varchar(1) NULL,
        context varchar(12) NOT NULL DEFAULT 'CHILD',
        repeat_every_days int NULL,
        active boolean NOT NULL DEFAULT true,
        CONSTRAINT uq_vaccine_schedule_dose UNIQUE (schedule_code, code)
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS patient_immunization (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id uuid NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
        vaccine_id uuid NULL REFERENCES vaccine(id) ON DELETE SET NULL,
        schedule_dose_id uuid NULL REFERENCES vaccine_schedule_dose(id) ON DELETE SET NULL,
        free_label text NULL,
        administered_on date NOT NULL,
        lot_number text NULL,
        site varchar(40) NULL,
        facility_id uuid NULL,
        doctor_id uuid NULL,
        visit_id uuid NULL,
        source varchar(16) NOT NULL DEFAULT 'SELF',
        verified boolean NOT NULL DEFAULT false,
        document_id uuid NULL,
        recorded_by_user_id uuid NULL,
        note text NULL,
        deleted_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_immunization_source CHECK (source IN ('SELF', 'FAMILY', 'DOCTOR', 'FACILITY', 'LEGACY_IMPORT'))
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_immunization_patient ON patient_immunization (patient_id, administered_on)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS growth_measurement (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id uuid NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
        measured_on date NOT NULL,
        weight_kg numeric(6,3) NULL,
        height_cm numeric(6,2) NULL,
        head_cm numeric(5,2) NULL,
        source varchar(16) NOT NULL DEFAULT 'SELF',
        verified boolean NOT NULL DEFAULT false,
        visit_id uuid NULL,
        recorded_by_user_id uuid NULL,
        deleted_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_growth_patient ON growth_measurement (patient_id, measured_on)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS patient_condition (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id uuid NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
        kind varchar(24) NOT NULL,
        code varchar(30) NULL,
        label text NOT NULL,
        relative varchar(20) NULL,
        onset_date date NULL,
        status varchar(12) NOT NULL DEFAULT 'ACTIVE',
        severity varchar(12) NULL,
        reaction text NULL,
        note text NULL,
        source varchar(16) NOT NULL DEFAULT 'SELF',
        verified boolean NOT NULL DEFAULT false,
        recorded_by_user_id uuid NULL,
        deleted_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_condition_kind CHECK (kind IN ('CHRONIC', 'ALLERGY', 'ANTECEDENT_MEDICAL', 'ANTECEDENT_SURGICAL', 'FAMILY_HISTORY')),
        CONSTRAINT ck_condition_status CHECK (status IN ('ACTIVE', 'RESOLVED'))
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_condition_patient ON patient_condition (patient_id, kind)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS screening_rule (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(40) NOT NULL UNIQUE,
        name_fr varchar(160) NOT NULL,
        name_en varchar(160) NULL,
        name_ar varchar(160) NULL,
        sex varchar(1) NULL,
        age_min_years int NOT NULL DEFAULT 0,
        age_max_years int NULL,
        interval_months int NOT NULL,
        condition_codes text[] NOT NULL DEFAULT '{}',
        lab_test_codes text[] NOT NULL DEFAULT '{}',
        active boolean NOT NULL DEFAULT true,
        sort int NOT NULL DEFAULT 0
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS patient_screening (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id uuid NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
        rule_id uuid NOT NULL REFERENCES screening_rule(id) ON DELETE CASCADE,
        done_on date NOT NULL,
        result_note text NULL,
        lab_order_id uuid NULL,
        source varchar(16) NOT NULL DEFAULT 'SELF',
        verified boolean NOT NULL DEFAULT false,
        recorded_by_user_id uuid NULL,
        deleted_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_screening_patient ON patient_screening (patient_id, rule_id, done_on)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS pregnancy (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id uuid NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
        lmp_date date NOT NULL,
        edd date NOT NULL,
        status varchar(10) NOT NULL DEFAULT 'ACTIVE',
        gravida int NULL,
        para int NULL,
        risk_note text NULL,
        ended_on date NULL,
        outcome varchar(20) NULL,
        baby_patient_id uuid NULL,
        source varchar(16) NOT NULL DEFAULT 'SELF',
        verified boolean NOT NULL DEFAULT false,
        recorded_by_user_id uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_pregnancy_status CHECK (status IN ('ACTIVE', 'DELIVERED', 'ENDED'))
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_pregnancy_patient ON pregnancy (patient_id, status)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS who_growth_lms (
        indicator varchar(8) NOT NULL,
        sex varchar(1) NOT NULL,
        age_days int NOT NULL,
        l numeric(12,6) NOT NULL,
        m numeric(12,6) NOT NULL,
        s numeric(12,6) NOT NULL,
        PRIMARY KEY (indicator, sex, age_days)
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS booklet_share (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id uuid NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
        token_hash varchar(64) NOT NULL UNIQUE,
        created_by_user_id uuid NOT NULL,
        expires_at timestamptz NOT NULL,
        revoked_at timestamptz NULL,
        access_count int NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS booklet_sticker (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id uuid NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
        token varchar(64) NOT NULL UNIQUE,
        created_by_user_id uuid NOT NULL,
        revoked_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS booklet_reminder_sent (
        patient_id uuid NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
        key varchar(80) NOT NULL,
        sent_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (patient_id, key)
      )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of [
      'booklet_reminder_sent',
      'booklet_sticker',
      'booklet_share',
      'who_growth_lms',
      'pregnancy',
      'patient_screening',
      'screening_rule',
      'patient_condition',
      'growth_measurement',
      'patient_immunization',
      'vaccine_schedule_dose',
      'vaccine',
    ]) {
      await q.query(`DROP TABLE IF EXISTS ${t}`);
    }
  }
}
