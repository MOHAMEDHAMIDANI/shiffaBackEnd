import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Date-based closures (vacation, public holidays, works…). A closure of a
 * facility closes its branches, its internal facilities and its hospital
 * services; branch_id / service_id narrow it to one branch / one service.
 * Read by AvailabilityService — the single "is it open?" rule.
 */
export class FacilityClosures1791500000005 implements MigrationInterface {
  name = 'FacilityClosures1791500000005';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS facility_closure (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        clinic_id uuid NOT NULL REFERENCES clinic(id) ON DELETE CASCADE,
        branch_id uuid NULL REFERENCES clinic_branch(id) ON DELETE CASCADE,
        service_id uuid NULL REFERENCES department(id) ON DELETE CASCADE,
        start_date date NOT NULL,
        end_date date NOT NULL,
        reason varchar(20) NOT NULL DEFAULT 'VACATION',
        note varchar(300) NULL,
        created_by uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_facility_closure_dates CHECK (end_date >= start_date),
        CONSTRAINT ck_facility_closure_reason CHECK (reason IN ('VACATION', 'HOLIDAY', 'WORKS', 'OTHER'))
      )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_facility_closure_range ON facility_closure (clinic_id, start_date, end_date)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS facility_closure`);
  }
}
