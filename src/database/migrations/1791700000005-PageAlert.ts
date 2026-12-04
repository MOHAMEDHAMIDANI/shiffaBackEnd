import { MigrationInterface, QueryRunner } from 'typeorm';

/** Pager (src/pager): page a role / a service role / a person, with ack + escalation. */
export class PageAlert1791700000005 implements MigrationInterface {
  name = 'PageAlert1791700000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS page_alert (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        clinic_id uuid NOT NULL,
        branch_id uuid NULL,
        service_id uuid NULL,
        patient_id uuid NULL,
        bed_id uuid NULL,
        admission_id uuid NULL,
        location varchar(200) NULL,
        priority varchar(12) NOT NULL DEFAULT 'URGENT',
        reason varchar(500) NOT NULL,
        target_kind varchar(14) NOT NULL,
        target_role varchar(60) NULL,
        target_user_id uuid NULL,
        recipients uuid[] NOT NULL DEFAULT '{}',
        status varchar(12) NOT NULL DEFAULT 'SENT',
        acked_by_id uuid NULL,
        acked_at timestamptz NULL,
        declined_by uuid[] NOT NULL DEFAULT '{}',
        escalation_level int NOT NULL DEFAULT 0,
        escalate_after_min int NOT NULL DEFAULT 5,
        created_by_id uuid NOT NULL,
        resolved_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_page_alert_clinic_created" ON page_alert (clinic_id, created_at)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_page_alert_status" ON page_alert (status)`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_page_alert_recipients" ON page_alert USING gin (recipients)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS page_alert`);
  }
}
