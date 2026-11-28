import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * LIS phase B2 + branch scoping:
 *  - ancillary_order.destination_branch_id: the branch of the performing
 *    facility handling the order (lab / radiology). NULL = not yet taken by a
 *    branch (every branch of the facility sees it until one receives it).
 *  - lab_report: one row per signed version of a lab report (biologist
 *    signature, Ed25519 like radiology). A correction creates a new version
 *    and supersedes the previous one.
 *  - lab_result_value: biological validation and critical-value acknowledgement.
 */
export class LisReportsBranches1791600000004 implements MigrationInterface {
  name = 'LisReportsBranches1791600000004';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE ancillary_order ADD COLUMN IF NOT EXISTS destination_branch_id uuid NULL`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_ancillary_order_dest_branch ON ancillary_order (destination_clinic_id, destination_branch_id)`,
    );

    await q.query(`
      CREATE TABLE IF NOT EXISTS lab_report (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id uuid NOT NULL REFERENCES ancillary_order(id) ON DELETE CASCADE,
        version int NOT NULL DEFAULT 1,
        status varchar(12) NOT NULL DEFAULT 'SIGNED',
        partial boolean NOT NULL DEFAULT false,
        comment text NULL,
        signed_at timestamptz NULL,
        signed_by_doctor_id uuid NULL,
        signed_by_user_id uuid NULL,
        canonical_hash varchar(64) NULL,
        doc_signature text NULL,
        qr_token varchar(64) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_lab_report_status CHECK (status IN ('SIGNED', 'SUPERSEDED')),
        CONSTRAINT uq_lab_report_version UNIQUE (order_id, version)
      )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_lab_report_qr ON lab_report (qr_token)`);

    await q.query(`
      ALTER TABLE lab_result_value
        ADD COLUMN IF NOT EXISTS bio_validated_by uuid NULL,
        ADD COLUMN IF NOT EXISTS bio_validated_at timestamptz NULL,
        ADD COLUMN IF NOT EXISTS critical_notified_at timestamptz NULL,
        ADD COLUMN IF NOT EXISTS critical_acked_at timestamptz NULL,
        ADD COLUMN IF NOT EXISTS critical_acked_by uuid NULL`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_lab_result_patient_bio ON lab_result_value (patient_id, test_id, bio_validated_at)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS idx_lab_result_patient_bio`);
    await q.query(`
      ALTER TABLE lab_result_value
        DROP COLUMN IF EXISTS critical_acked_by,
        DROP COLUMN IF EXISTS critical_acked_at,
        DROP COLUMN IF EXISTS critical_notified_at,
        DROP COLUMN IF EXISTS bio_validated_at,
        DROP COLUMN IF EXISTS bio_validated_by`);
    await q.query(`DROP TABLE IF EXISTS lab_report`);
    await q.query(`DROP INDEX IF EXISTS idx_ancillary_order_dest_branch`);
    await q.query(`ALTER TABLE ancillary_order DROP COLUMN IF EXISTS destination_branch_id`);
  }
}
