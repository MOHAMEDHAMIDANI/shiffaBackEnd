import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the REVOKED prescription status and cryptographic signing columns.
 *
 * Changes:
 *   1. Adds 'REVOKED' to the prescription status enum type.
 *      - Tries the TypeORM-generated enum name first (`prescription_status_enum`),
 *        then falls back to the legacy plain name (`prescription_status`),
 *        and silently ignores `undefined_object` if the type is named differently.
 *      - Uses DO $$ … $$ blocks with EXCEPTION handlers so each attempt is
 *        idempotent — `ALTER TYPE … ADD VALUE IF NOT EXISTS` is itself safe to
 *        repeat, but wrapping it in a DO block means we can also catch the case
 *        where the type doesn't exist at all on a fresh schema.
 *
 *   2. Adds four signing columns to the `prescription` table:
 *        - verificationToken varchar  UNIQUE (partial, where NOT NULL)
 *        - canonicalHash     varchar  — SHA-256 hex of canonical JSON
 *        - rxSignature       text     — Ed25519 base64 signature
 *        - signedAt          timestamptz
 *
 * IMPORTANT:  `ALTER TYPE … ADD VALUE` cannot run inside a transaction in
 * PostgreSQL < 12. Postgres 12+ allows it, but only for new values added via
 * ADD VALUE (not renamed/dropped). We set `transaction = false` so TypeORM
 * runs this migration outside its normal BEGIN/COMMIT wrapper, guaranteeing
 * compatibility across Postgres 11-16.
 */
export class AddRevokedStatusToPrescription1789700000001
  implements MigrationInterface
{
  name = 'AddRevokedStatusToPrescription1789700000001';

  /** Run outside the default transaction so ALTER TYPE ADD VALUE is safe. */
  transaction = false;

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── 1. Add REVOKED to the prescription status enum ───────────────────────
    // Try both known type names; silence errors if neither exists.
    await queryRunner.query(`
      DO $$
      BEGIN
        ALTER TYPE "prescription_status_enum" ADD VALUE IF NOT EXISTS 'REVOKED';
      EXCEPTION
        WHEN undefined_object THEN NULL;
      END $$;
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        ALTER TYPE "prescription_status" ADD VALUE IF NOT EXISTS 'REVOKED';
      EXCEPTION
        WHEN undefined_object THEN NULL;
      END $$;
    `);

    // ── 2. Add cryptographic signing columns to prescription ─────────────────
    await queryRunner.query(`
      ALTER TABLE "prescription"
        ADD COLUMN IF NOT EXISTS "verificationToken" character varying,
        ADD COLUMN IF NOT EXISTS "canonicalHash"     character varying,
        ADD COLUMN IF NOT EXISTS "rxSignature"       text,
        ADD COLUMN IF NOT EXISTS "signedAt"          TIMESTAMP WITH TIME ZONE;
    `);

    // ── 3. Partial unique index on verificationToken (where NOT NULL) ─────────
    // Partial index keeps the constraint lean (NULLs don't compete) and allows
    // un-signed prescriptions to coexist without dummy token values.
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_prescription_verificationToken"
        ON "prescription" ("verificationToken")
        WHERE "verificationToken" IS NOT NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Note: PostgreSQL does not support removing enum values safely — the
    // REVOKED value is intentionally not removed in the down migration.
    // To fully reverse, recreate the enum without it and update all references.

    await queryRunner.query(`
      DROP INDEX IF EXISTS "UQ_prescription_verificationToken";
    `);

    await queryRunner.query(`
      ALTER TABLE "prescription"
        DROP COLUMN IF EXISTS "signedAt",
        DROP COLUMN IF EXISTS "rxSignature",
        DROP COLUMN IF EXISTS "canonicalHash",
        DROP COLUMN IF EXISTS "verificationToken";
    `);
  }
}
