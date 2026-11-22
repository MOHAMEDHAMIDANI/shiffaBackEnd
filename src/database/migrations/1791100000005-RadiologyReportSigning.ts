import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RIS v2 phase 4: rich, digitally signed radiology reports (same model as
 * letters and consultation reports, see DocumentSigningService).
 *  - report_html: sanitized TipTap body (Indication / Technique / Findings ...)
 *  - signature fields + qr_token for public verification
 *  - report_template.body_html: rich template inserted in the editor
 * Reports finalized before digital signing keep a QR and verify as LEGACY.
 */
export class RadiologyReportSigning1791100000005 implements MigrationInterface {
  name = 'RadiologyReportSigning1791100000005';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "radiology_result"
        ADD COLUMN IF NOT EXISTS "report_html" text,
        ADD COLUMN IF NOT EXISTS "qr_token" varchar(100),
        ADD COLUMN IF NOT EXISTS "signed_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN IF NOT EXISTS "signed_by_doctor_id" uuid,
        ADD COLUMN IF NOT EXISTS "canonical_hash" varchar(64),
        ADD COLUMN IF NOT EXISTS "doc_signature" text,
        ADD COLUMN IF NOT EXISTS "signature_legacy" boolean NOT NULL DEFAULT false`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_radiology_result_qr_token" ON "radiology_result" ("qr_token") WHERE "qr_token" IS NOT NULL`,
    );
    await q.query(
      `UPDATE "radiology_result"
         SET "signature_legacy" = true,
             "qr_token" = COALESCE("qr_token", replace(uuid_generate_v4()::text, '-', ''))
       WHERE "report_status"::text IN ('FINAL', 'ADDENDUM') AND "signed_at" IS NULL`,
    );
    await q.query(`ALTER TABLE "report_template" ADD COLUMN IF NOT EXISTS "body_html" text`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "report_template" DROP COLUMN IF EXISTS "body_html"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_radiology_result_qr_token"`);
    await q.query(`
      ALTER TABLE "radiology_result"
        DROP COLUMN IF EXISTS "signature_legacy",
        DROP COLUMN IF EXISTS "doc_signature",
        DROP COLUMN IF EXISTS "canonical_hash",
        DROP COLUMN IF EXISTS "signed_by_doctor_id",
        DROP COLUMN IF EXISTS "signed_at",
        DROP COLUMN IF EXISTS "qr_token",
        DROP COLUMN IF EXISTS "report_html"`);
  }
}
