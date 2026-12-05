import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Specialty records (src/specialty/records): one engine for every specialty
 * module. specialty_episode = a case followed over time (pregnancy…);
 * specialty_record = one clinical record. `data` is encrypted JSON.
 */
export class SpecialtyRecords1791800000002 implements MigrationInterface {
  name = 'SpecialtyRecords1791800000002';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS specialty_episode (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        patient_id uuid NOT NULL,
        kind varchar(40) NOT NULL,
        specialty_key varchar(60) NULL,
        status varchar(20) NOT NULL DEFAULT 'ACTIVE',
        started_on date NOT NULL,
        ended_on date NULL,
        data text NOT NULL,
        link_ref uuid NULL,
        facility_id uuid NULL,
        doctor_id uuid NULL,
        created_by_user_id uuid NOT NULL,
        deleted_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_specialty_episode_patient ON specialty_episode (patient_id, kind, status)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS specialty_record (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        patient_id uuid NOT NULL,
        record_type varchar(40) NOT NULL,
        specialty_key varchar(60) NULL,
        episode_id uuid NULL REFERENCES specialty_episode(id) ON DELETE SET NULL,
        visit_id uuid NULL,
        recorded_on date NOT NULL,
        data text NOT NULL,
        attachments uuid[] NOT NULL DEFAULT '{}',
        facility_id uuid NULL,
        doctor_id uuid NULL,
        recorded_by_user_id uuid NOT NULL,
        deleted_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_specialty_record_patient ON specialty_record (patient_id, record_type, recorded_on)`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_specialty_record_episode ON specialty_record (episode_id)`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_specialty_record_visit ON specialty_record (visit_id)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS specialty_record`);
    await q.query(`DROP TABLE IF EXISTS specialty_episode`);
  }
}
