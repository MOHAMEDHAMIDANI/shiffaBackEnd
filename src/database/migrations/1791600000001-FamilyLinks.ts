import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Family access: a user (grantee) may act for another patient.
 *  - GUARDIAN: the patient has no account (child, elderly parent) and is
 *    managed by the grantee.
 *  - DELEGATE: the patient has their own account and invited the grantee.
 * permission: VIEW < BOOK < MANAGE. Only ACTIVE links grant anything.
 * Contact targets and invite tokens are stored as hashes only.
 */
export class FamilyLinks1791600000001 implements MigrationInterface {
  name = 'FamilyLinks1791600000001';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS family_link (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        patient_id uuid NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
        grantee_user_id uuid NULL REFERENCES "user"(id) ON DELETE CASCADE,
        kind varchar(12) NOT NULL,
        relation varchar(16) NOT NULL DEFAULT 'OTHER',
        permission varchar(8) NOT NULL DEFAULT 'VIEW',
        status varchar(10) NOT NULL DEFAULT 'PENDING',
        invite_token_hash varchar(64) NULL,
        invite_target_hash varchar(64) NULL,
        invited_by_user_id uuid NULL,
        expires_at timestamptz NULL,
        accepted_at timestamptz NULL,
        revoked_at timestamptz NULL,
        revoked_by_user_id uuid NULL,
        notify_copy boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ck_family_link_kind CHECK (kind IN ('GUARDIAN', 'DELEGATE')),
        CONSTRAINT ck_family_link_relation CHECK (relation IN ('CHILD', 'PARENT', 'SPOUSE', 'SIBLING', 'GRANDPARENT', 'GRANDCHILD', 'OTHER')),
        CONSTRAINT ck_family_link_permission CHECK (permission IN ('VIEW', 'BOOK', 'MANAGE')),
        CONSTRAINT ck_family_link_status CHECK (status IN ('PENDING', 'ACTIVE', 'DECLINED', 'REVOKED', 'EXPIRED'))
      )`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_family_link_live
         ON family_link (patient_id, grantee_user_id)
         WHERE status IN ('PENDING', 'ACTIVE') AND grantee_user_id IS NOT NULL`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_family_link_grantee ON family_link (grantee_user_id, status)`,
    );
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_family_link_patient ON family_link (patient_id, status)`,
    );
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_family_link_invite ON family_link (invite_token_hash)
         WHERE invite_token_hash IS NOT NULL`,
    );

    // Medication reminders were keyed by account only; a dependent has none.
    await q.query(`ALTER TABLE medication_reminder ADD COLUMN IF NOT EXISTS patient_id uuid NULL`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS idx_medication_reminder_patient ON medication_reminder (patient_id)`,
    );
    // UUID-only backfill (no encrypted columns involved).
    await q.query(`
      UPDATE medication_reminder mr SET patient_id = p.id
        FROM patient p
       WHERE p.user_id = mr."userId" AND mr.patient_id IS NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS idx_medication_reminder_patient`);
    await q.query(`ALTER TABLE medication_reminder DROP COLUMN IF EXISTS patient_id`);
    await q.query(`DROP TABLE IF EXISTS family_link`);
  }
}
