import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RIS v2: DICOM agent remote control + worklist lifecycle.
 * Runs in the global transaction (migrationsTransactionMode "all"): on
 * Postgres >= 12 ADD VALUE is allowed in a transaction, and no migration uses
 * the new values (they are only used at runtime).
 */
export class DicomAgentV21791100000001 implements MigrationInterface {
  name = 'DicomAgentV21791100000001';

  public async up(q: QueryRunner): Promise<void> {
    // The column's enum type name differs between databases
    // (mwl_sync_status_enum vs ancillary_order_mwl_sync_status_enum):
    // read it from the column itself.
    const [col]: Array<{ typname: string }> = await q.query(`
      SELECT t.typname FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_type t ON t.oid = a.atttypid
      WHERE n.nspname = 'public' AND c.relname = 'ancillary_order'
        AND a.attname = 'mwl_sync_status' AND NOT a.attisdropped AND t.typtype = 'e'
    `);
    if (col?.typname) {
      for (const value of ['REMOVE_PENDING', 'REMOVED']) {
        await q.query(`ALTER TYPE "public"."${col.typname}" ADD VALUE IF NOT EXISTS '${value}'`);
      }
    }

    await q.query(`ALTER TABLE "ancillary_order" ADD COLUMN IF NOT EXISTS "mwl_worklist_id" varchar(100)`);

    await q.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'dicom_agent_command_type_enum') THEN
          CREATE TYPE "public"."dicom_agent_command_type_enum" AS ENUM
            ('PAUSE','RESUME','RESTART','RESYNC_WORKLIST','UPDATE','ROTATE_SECRET','ECHO_TEST','UPLOAD_LOGS');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'dicom_agent_command_status_enum') THEN
          CREATE TYPE "public"."dicom_agent_command_status_enum" AS ENUM
            ('PENDING','SENT','DONE','FAILED','EXPIRED');
        END IF;
      END $$;`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "dicom_agent_command" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "type" "public"."dicom_agent_command_type_enum" NOT NULL,
        "payload" jsonb,
        "status" "public"."dicom_agent_command_status_enum" NOT NULL DEFAULT 'PENDING',
        "result" jsonb,
        "created_by" uuid,
        "sent_at" TIMESTAMP WITH TIME ZONE,
        "completed_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_dicom_agent_command" PRIMARY KEY ("id"),
        CONSTRAINT "FK_dicom_agent_command_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE
      )`);
    await q.query(
      `CREATE INDEX IF NOT EXISTS "IDX_dicom_agent_command_clinic_status" ON "dicom_agent_command" ("clinic_id", "status")`,
    );

    // Gateway secrets were stored in clear in facility_config, which several
    // clinic endpoints return. Keep only a SHA-256 hash (the agent keeps the
    // secret; running gateways keep working).
    await q.query(
      `UPDATE "clinic"
         SET "facility_config" = ("facility_config" - 'dicomWebhookSecret' - 'dicomPendingSecret')
           || jsonb_build_object('dicomSecretHash',
                encode(sha256(convert_to("facility_config"->>'dicomWebhookSecret', 'UTF8')), 'hex'))
       WHERE "facility_config" ? 'dicomWebhookSecret'
         AND COALESCE("facility_config"->>'dicomWebhookSecret', '') <> ''`,
    );

    // Activation codes used to be stored in clear and the secret was rotated
    // at code generation. Drop any pending clear-text code; owners generate a new one.
    await q.query(
      `UPDATE "clinic" SET "facility_config" = "facility_config" - 'pendingActivationCode'
       WHERE "facility_config" ? 'pendingActivationCode'`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "dicom_agent_command"`);
    await q.query(`DROP TYPE IF EXISTS "public"."dicom_agent_command_status_enum"`);
    await q.query(`DROP TYPE IF EXISTS "public"."dicom_agent_command_type_enum"`);
    await q.query(`ALTER TABLE "ancillary_order" DROP COLUMN IF EXISTS "mwl_worklist_id"`);
    // Enum values REMOVE_PENDING / REMOVED cannot be dropped from Postgres enums.
  }
}
