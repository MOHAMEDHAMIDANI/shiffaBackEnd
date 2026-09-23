import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds template/branding columns introduced after the initial branding migration:
 *   - logoUrl            varchar   — CDN URL of an uploaded logo (overrides clinic logo)
 *   - fontFamily         varchar   — PDF body font ('Helvetica' | 'Times-Roman' | 'Courier')
 *   - headerLayout       varchar   — logo placement ('logo-right' | 'logo-left' | 'logo-center' | 'no-logo')
 *   - footerText         varchar(200) — optional custom footer line
 *   - letterheadImageUrl varchar   — full-page letterhead background image URL
 *   - headerMarginTop    integer   DEFAULT 0 — top clearance in mm for pre-printed stationery
 *   - footerMarginBottom integer   DEFAULT 0 — bottom clearance in mm for pre-printed stationery
 *
 * All ADD COLUMN statements are idempotent (IF NOT EXISTS) so this migration is
 * safe to re-run and safe to apply against a DB that was already partially migrated.
 *
 * IMPORTANT: This migration does NOT use `ALTER TYPE … ADD VALUE` inside a
 * transaction, so no `transaction = false` override is needed.
 */
export class AddTemplateFieldsToPrintConfig1789700000000
  implements MigrationInterface
{
  name = 'AddTemplateFieldsToPrintConfig1789700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── URL-based branding fields ────────────────────────────────────────────
    await queryRunner.query(`
      ALTER TABLE "prescription_print_config"
        ADD COLUMN IF NOT EXISTS "logoUrl"            character varying,
        ADD COLUMN IF NOT EXISTS "fontFamily"         character varying,
        ADD COLUMN IF NOT EXISTS "headerLayout"       character varying,
        ADD COLUMN IF NOT EXISTS "footerText"         character varying(200),
        ADD COLUMN IF NOT EXISTS "letterheadImageUrl" character varying;
    `);

    // ── Margin calibration fields (for pre-printed stationery) ───────────────
    await queryRunner.query(`
      ALTER TABLE "prescription_print_config"
        ADD COLUMN IF NOT EXISTS "headerMarginTop"    integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "footerMarginBottom" integer NOT NULL DEFAULT 0;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "prescription_print_config"
        DROP COLUMN IF EXISTS "footerMarginBottom",
        DROP COLUMN IF EXISTS "headerMarginTop",
        DROP COLUMN IF EXISTS "letterheadImageUrl",
        DROP COLUMN IF EXISTS "footerText",
        DROP COLUMN IF EXISTS "headerLayout",
        DROP COLUMN IF EXISTS "fontFamily",
        DROP COLUMN IF EXISTS "logoUrl";
    `);
  }
}
