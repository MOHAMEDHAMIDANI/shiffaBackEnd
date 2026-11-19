import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Referrals (orientation) from the consultation page: internal colleague,
 * Shiffa network doctor (chat + time-limited document access) or paper letter.
 * Also adds the DOCTOR_DOCTOR conversation type used by network referrals and
 * doctor-to-doctor chat.
 */
export class Referral1791200000002 implements MigrationInterface {
  name = 'Referral1791200000002';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`DO $$ BEGIN
      CREATE TYPE "referral_mode_enum" AS ENUM ('INTERNAL', 'NETWORK', 'PAPER');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
    await q.query(`DO $$ BEGIN
      CREATE TYPE "referral_status_enum" AS ENUM ('SENT', 'ACCEPTED', 'DECLINED', 'COMPLETED', 'CANCELLED');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);
    await q.query(`DO $$ BEGIN
      CREATE TYPE "referral_urgency_enum" AS ENUM ('ROUTINE', 'URGENT', 'EMERGENCY');
    EXCEPTION WHEN duplicate_object THEN NULL; END $$;`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "referral" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "patient_id" uuid NOT NULL,
        "from_doctor_id" uuid NOT NULL,
        "from_user_id" uuid NOT NULL,
        "from_clinic_id" uuid,
        "from_branch_id" uuid,
        "visit_id" uuid,
        "to_doctor_id" uuid,
        "to_user_id" uuid,
        "to_clinic_id" uuid,
        "to_name" varchar(255),
        "mode" "referral_mode_enum" NOT NULL,
        "specialty" varchar(120),
        "urgency" "referral_urgency_enum" NOT NULL DEFAULT 'ROUTINE',
        "reason" text NOT NULL,
        "clinical_summary" text,
        "question" text,
        "shared_document_ids" uuid[] NOT NULL DEFAULT '{}',
        "shared_items" jsonb NOT NULL DEFAULT '[]',
        "status" "referral_status_enum" NOT NULL DEFAULT 'SENT',
        "response_note" text,
        "conversation_id" uuid,
        "letter_id" uuid,
        "access_expires_at" timestamptz,
        "responded_at" timestamptz,
        "completed_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_referral" PRIMARY KEY ("id"),
        CONSTRAINT "FK_referral_patient" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_referral_from_doctor" FOREIGN KEY ("from_doctor_id") REFERENCES "doctor"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_referral_to_doctor" FOREIGN KEY ("to_doctor_id") REFERENCES "doctor"("id") ON DELETE SET NULL
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_referral_to_status" ON "referral" ("to_user_id", "status")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_referral_from_status" ON "referral" ("from_user_id", "status")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_referral_patient" ON "referral" ("patient_id")`);

    const rows: Array<{ typname: string }> = await q.query(`
      SELECT t.typname FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_type t ON t.oid = a.atttypid
      WHERE c.relname = 'conversation' AND a.attname = 'type' AND t.typtype = 'e'
    `);
    for (const { typname } of rows) {
      for (const value of ['DOCTOR_DOCTOR', 'STAFF_DIRECT']) {
        await q.query(`ALTER TYPE "${typname}" ADD VALUE IF NOT EXISTS '${value}'`);
      }
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "referral"`);
    await q.query(`DROP TYPE IF EXISTS "referral_urgency_enum"`);
    await q.query(`DROP TYPE IF EXISTS "referral_status_enum"`);
    await q.query(`DROP TYPE IF EXISTS "referral_mode_enum"`);
    // Postgres cannot drop enum values (DOCTOR_DOCTOR / STAFF_DIRECT stay).
  }
}
