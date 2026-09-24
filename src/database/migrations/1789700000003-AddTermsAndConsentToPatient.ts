import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds terms-acceptance and data-consent expiry tracking to the `patient` table.
 *
 * New columns
 * ───────────
 * • termsAcceptedAt       TIMESTAMPTZ  — exact UTC timestamp the patient accepted the ToS.
 *                                        NULL means they were created before ToS tracking,
 *                                        or their acceptance was not yet recorded.
 *
 * • dataConsentExpiresAt  TIMESTAMPTZ  — the date the 5-year consent window closes.
 *                                        Set to (termsAcceptedAt + 5 years) on first
 *                                        sign-up, then extended by 5 years on each renewal.
 *                                        NULL for pre-ToS patients until they next log in.
 *
 * New index
 * ─────────
 * • IDX_patient_data_consent_expires  — partial index on dataConsentExpiresAt WHERE NOT NULL.
 *   Allows the consent-renewal notification job to efficiently find patients whose
 *   consent window is approaching or has passed, without scanning the full table.
 *
 * Safety guarantees
 * ─────────────────
 * • ADD COLUMN IF NOT EXISTS — idempotent; safe to re-run on a DB that was partially migrated.
 * • CREATE INDEX IF NOT EXISTS — idempotent; safe to re-run.
 * • All DDL runs inside a single transaction (TypeORM default) so the migration is atomic.
 *
 * Rollback
 * ────────
 * down() drops the index first, then the columns in reverse-dependency order.
 */
export class AddTermsAndConsentToPatient1789700000003
  implements MigrationInterface
{
  name = 'AddTermsAndConsentToPatient1789700000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── 1. Add the two consent-tracking columns ─────────────────────────────
    await queryRunner.query(`
      ALTER TABLE "patient"
        ADD COLUMN IF NOT EXISTS "termsAcceptedAt"      TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS "dataConsentExpiresAt" TIMESTAMPTZ;
    `);

    // ── 2. Partial index for efficient consent-renewal queries ───────────────
    // Only indexes rows that actually have an expiry date (i.e. post-ToS patients),
    // keeping the index small and the planner happy for range scans.
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_patient_data_consent_expires"
        ON "patient" ("dataConsentExpiresAt")
        WHERE "dataConsentExpiresAt" IS NOT NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop the index first to avoid constraint violations, then the columns.
    await queryRunner.query(`
      DROP INDEX IF EXISTS "public"."IDX_patient_data_consent_expires";
    `);

    await queryRunner.query(`
      ALTER TABLE "patient"
        DROP COLUMN IF EXISTS "dataConsentExpiresAt",
        DROP COLUMN IF EXISTS "termsAcceptedAt";
    `);
  }
}
