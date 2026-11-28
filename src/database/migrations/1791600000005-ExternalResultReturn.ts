import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Paper orders (lab / radiology) done outside Shiffa: the facility scans the
 * QR on the paper, proves its phone by SMS code and deposits the result; it
 * reaches the prescriber and the patient, marked "external, not verified".
 * The patient can also add the paper result themselves.
 */
export class ExternalResultReturn1791600000005 implements MigrationInterface {
  name = 'ExternalResultReturn1791600000005';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS external_result_submission (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id uuid NOT NULL REFERENCES ancillary_order(id) ON DELETE CASCADE,
        source varchar(10) NOT NULL DEFAULT 'FACILITY',
        facility_name text NULL,
        facility_wilaya varchar(60) NULL,
        phone_hash varchar(64) NULL,
        phone_encrypted text NULL,
        submitted_by_user_id uuid NULL,
        document_ids uuid[] NOT NULL DEFAULT '{}',
        note text NULL,
        status varchar(10) NOT NULL DEFAULT 'SUBMITTED',
        version int NOT NULL DEFAULT 1,
        ip_hash varchar(64) NULL,
        reviewed_by uuid NULL,
        reviewed_at timestamptz NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_ext_result_source CHECK (source IN ('FACILITY', 'PATIENT')),
        CONSTRAINT ck_ext_result_status CHECK (status IN ('SUBMITTED', 'CORRECTED', 'REVIEWED', 'REJECTED'))
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_ext_result_order ON external_result_submission (order_id, created_at)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS external_result_otp (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id uuid NOT NULL REFERENCES ancillary_order(id) ON DELETE CASCADE,
        phone_hash varchar(64) NOT NULL,
        code_hash varchar(64) NOT NULL,
        attempts int NOT NULL DEFAULT 0,
        expires_at timestamptz NOT NULL,
        used_at timestamptz NULL,
        ip_hash varchar(64) NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_ext_result_otp ON external_result_otp (order_id, phone_hash, created_at)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS external_result_otp`);
    await q.query(`DROP TABLE IF EXISTS external_result_submission`);
  }
}
