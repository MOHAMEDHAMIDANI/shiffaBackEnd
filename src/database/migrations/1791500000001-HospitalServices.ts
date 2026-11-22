import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hospital services (phase 1A):
 *  - `department` becomes the clinical Service: head_doctor_id (FK doctor)
 *    replaces the loose head_id, + optional specialty.
 *  - service_member: doctors / staff working in a service, with a role.
 */
export class HospitalServices1791500000001 implements MigrationInterface {
  name = 'HospitalServices1791500000001';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE department ADD COLUMN IF NOT EXISTS specialty varchar(120) NULL`);
    await q.query(`ALTER TABLE department ADD COLUMN IF NOT EXISTS head_doctor_id uuid NULL`);
    await q.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_department_head_doctor') THEN
          ALTER TABLE department ADD CONSTRAINT fk_department_head_doctor
            FOREIGN KEY (head_doctor_id) REFERENCES doctor(id) ON DELETE SET NULL;
        END IF;
      END $$`);

    // head_id held a userId or a staffId — keep it only when it points to a doctor.
    const hasHeadId = await q.hasColumn('department', 'head_id');
    if (hasHeadId) {
      await q.query(`
        UPDATE department d SET head_doctor_id = doc.id
          FROM doctor doc
         WHERE d.head_doctor_id IS NULL AND d.head_id IS NOT NULL
           AND (doc.id = d.head_id OR doc.user_id = d.head_id)`);
      await q.query(`ALTER TABLE department DROP COLUMN head_id`);
    }

    await q.query(`
      CREATE TABLE IF NOT EXISTS service_member (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        service_id uuid NOT NULL REFERENCES department(id) ON DELETE CASCADE,
        user_id uuid NOT NULL,
        doctor_id uuid NULL REFERENCES doctor(id) ON DELETE CASCADE,
        staff_id uuid NULL REFERENCES clinic_staff(id) ON DELETE CASCADE,
        role varchar(20) NOT NULL,
        is_active boolean NOT NULL DEFAULT true,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT uq_service_member_user UNIQUE (service_id, user_id),
        CONSTRAINT ck_service_member_person CHECK ((doctor_id IS NULL) <> (staff_id IS NULL))
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_service_member_service ON service_member (service_id)`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_service_member_user ON service_member (user_id)`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_service_member_doctor ON service_member (doctor_id)`);

    // Existing heads become HEAD members.
    await q.query(`
      INSERT INTO service_member (service_id, user_id, doctor_id, role)
      SELECT d.id, doc.user_id, doc.id, 'HEAD'
        FROM department d JOIN doctor doc ON doc.id = d.head_doctor_id
      ON CONFLICT (service_id, user_id) DO NOTHING`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS service_member`);
    await q.query(`ALTER TABLE department ADD COLUMN IF NOT EXISTS head_id uuid NULL`);
    await q.query(`UPDATE department SET head_id = head_doctor_id`);
    await q.query(`ALTER TABLE department DROP CONSTRAINT IF EXISTS fk_department_head_doctor`);
    await q.query(`ALTER TABLE department DROP COLUMN IF EXISTS head_doctor_id`);
    await q.query(`ALTER TABLE department DROP COLUMN IF EXISTS specialty`);
  }
}
