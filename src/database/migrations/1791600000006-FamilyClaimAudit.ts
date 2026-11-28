import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Family (phase A1):
 *  - family_claim_code: a guardian hands a dependent over to the dependent's
 *    own account (child turns 18, parent gets a phone). One-time code, hashed.
 *  - family_audit_log: who acted for whom (non-self writes, first view of a
 *    session, link changes).
 */
export class FamilyClaimAudit1791600000006 implements MigrationInterface {
  name = 'FamilyClaimAudit1791600000006';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS family_claim_code (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id uuid NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
        code_hash varchar(64) NOT NULL,
        created_by_user_id uuid NOT NULL,
        expires_at timestamptz NOT NULL,
        attempts int NOT NULL DEFAULT 0,
        used_at timestamptz NULL,
        used_by_user_id uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_family_claim_patient ON family_claim_code (patient_id, created_at)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS family_audit_log (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        actor_user_id uuid NOT NULL,
        patient_id uuid NULL,
        link_id uuid NULL,
        action varchar(40) NOT NULL,
        route varchar(200) NULL,
        meta jsonb NULL,
        at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_family_audit_patient ON family_audit_log (patient_id, at)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS family_audit_log`);
    await q.query(`DROP TABLE IF EXISTS family_claim_code`);
  }
}
