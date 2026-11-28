import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Guided health programs (phase A3), replacing the text-only health library:
 * a program is a list of dated steps (lesson, checklist, quiz, measurement,
 * vaccine, screening, appointment, lab test) anchored on a date (birth, last
 * period, enrolment). Templates are seeded by ProgramService (editable data).
 */
export class Programs1791600000008 implements MigrationInterface {
  name = 'Programs1791600000008';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS program_template (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        code varchar(40) NOT NULL UNIQUE,
        category varchar(20) NOT NULL,
        title jsonb NOT NULL,
        summary jsonb NOT NULL,
        anchor varchar(10) NOT NULL DEFAULT 'ENROLL',
        audience jsonb NOT NULL DEFAULT '{}',
        steps jsonb NOT NULL DEFAULT '[]',
        version int NOT NULL DEFAULT 1,
        active boolean NOT NULL DEFAULT true,
        sort int NOT NULL DEFAULT 0,
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_program_anchor CHECK (anchor IN ('ENROLL', 'DOB', 'LMP'))
      )`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS program_enrollment (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id uuid NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
        template_id uuid NOT NULL REFERENCES program_template(id) ON DELETE CASCADE,
        template_version int NOT NULL DEFAULT 1,
        anchor_date date NOT NULL,
        status varchar(10) NOT NULL DEFAULT 'ACTIVE',
        source varchar(10) NOT NULL DEFAULT 'SELF',
        enrolled_by_user_id uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        ended_at timestamptz NULL,
        CONSTRAINT ck_program_enrollment_status CHECK (status IN ('ACTIVE', 'COMPLETED', 'STOPPED'))
      )`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_program_enrollment_active ON program_enrollment (patient_id, template_id) WHERE status = 'ACTIVE'`,
    );
    await q.query(`
      CREATE TABLE IF NOT EXISTS program_step_state (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        enrollment_id uuid NOT NULL REFERENCES program_enrollment(id) ON DELETE CASCADE,
        step_key varchar(60) NOT NULL,
        due_on date NOT NULL,
        status varchar(10) NOT NULL DEFAULT 'PENDING',
        completed_at timestamptz NULL,
        answer text NULL,
        score int NULL,
        CONSTRAINT ck_program_step_status CHECK (status IN ('PENDING', 'DONE', 'SKIPPED')),
        CONSTRAINT uq_program_step UNIQUE (enrollment_id, step_key)
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_program_step_due ON program_step_state (due_on, status)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS program_suggestion_dismissal (
        patient_id uuid NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
        template_id uuid NOT NULL REFERENCES program_template(id) ON DELETE CASCADE,
        dismissed_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (patient_id, template_id)
      )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const t of ['program_suggestion_dismissal', 'program_step_state', 'program_enrollment', 'program_template']) {
      await q.query(`DROP TABLE IF EXISTS ${t}`);
    }
  }
}
