import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Digital signatures for visit letters, ancillary orders (lab / imaging) and
 * consultation reports (visit), matching what prescriptions already have.
 *
 * Adds to `visit_letter`, `ancillary_order`, `visit`:
 *   signed_at            timestamptz  — when the doctor signed
 *   signed_by_doctor_id  uuid         — key owner (doctor_signing_key.doctorId)
 *   canonical_hash       varchar(64)  — SHA-256 of the canonical content
 *   doc_signature        text         — Ed25519 signature (base64)
 *   signature_legacy     boolean      — issued before signing existed
 *
 * Every row that exists when this runs is marked `signature_legacy = true`:
 * those documents were printed with a QR code and handed to patients, so they
 * must keep verifying (shown as "issued before digital signing").
 * New rows default to false and need an explicit signature to get a QR.
 */
export class AddDocumentDigitalSignatures1790000000000
  implements MigrationInterface
{
  name = 'AddDocumentDigitalSignatures1790000000000';

  private readonly tables = ['visit_letter', 'ancillary_order', 'visit'];

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of this.tables) {
      await queryRunner.query(`
        ALTER TABLE "${table}"
          ADD COLUMN IF NOT EXISTS "signed_at"           timestamptz,
          ADD COLUMN IF NOT EXISTS "signed_by_doctor_id" uuid,
          ADD COLUMN IF NOT EXISTS "canonical_hash"      character varying(64),
          ADD COLUMN IF NOT EXISTS "doc_signature"       text,
          ADD COLUMN IF NOT EXISTS "signature_legacy"    boolean NOT NULL DEFAULT false
      `);
      await queryRunner.query(
        `UPDATE "${table}" SET "signature_legacy" = true WHERE "signed_at" IS NULL`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of this.tables) {
      await queryRunner.query(`
        ALTER TABLE "${table}"
          DROP COLUMN IF EXISTS "signature_legacy",
          DROP COLUMN IF EXISTS "doc_signature",
          DROP COLUMN IF EXISTS "canonical_hash",
          DROP COLUMN IF EXISTS "signed_by_doctor_id",
          DROP COLUMN IF EXISTS "signed_at"
      `);
    }
  }
}
