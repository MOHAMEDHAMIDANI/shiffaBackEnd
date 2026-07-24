import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Adds branding columns to prescription_print_config:
 *   - primaryColor  varchar  (nullable) — custom accent colour
 *   - secondaryColor varchar (nullable) — custom secondary colour
 *   - showLogo      boolean  NOT NULL DEFAULT true — use clinic logo in PDF header
 *
 * Also renames the two constraints that were created with legacy names in
 * AddPrescriptionPrintConfig1784600000000 to the TypeORM-generated names so
 * that future `migration:generate` runs don't see a drift.
 *
 * All statements are fully idempotent (IF NOT EXISTS / IF EXISTS / DO $$)
 * so the migration is safe to re-run on any environment.
 */
export class AddBrandingToPrescriptionPrintConfig1784723497153 implements MigrationInterface {
    name = 'AddBrandingToPrescriptionPrintConfig1784723497153';

    public async up(queryRunner: QueryRunner): Promise<void> {
        // ── 1. New colour columns ────────────────────────────────────────────
        await queryRunner.query(`
            ALTER TABLE "prescription_print_config"
                ADD COLUMN IF NOT EXISTS "primaryColor"   character varying,
                ADD COLUMN IF NOT EXISTS "secondaryColor" character varying
        `);

        // ── 2. Drop old logoBase64 if someone previously added it ────────────
        await queryRunner.query(`
            ALTER TABLE "prescription_print_config"
                DROP COLUMN IF EXISTS "logoBase64"
        `);

        // ── 3. showLogo toggle (replaces the logoBase64 concept) ─────────────
        await queryRunner.query(`
            ALTER TABLE "prescription_print_config"
                ADD COLUMN IF NOT EXISTS "showLogo" boolean NOT NULL DEFAULT true
        `);

        // ── 4. Normalise doctorId unique constraint name ─────────────────────
        //    Old name (from hand-written migration): UQ_prescription_print_config_doctor
        //    TypeORM-generated name:                 UQ_1ac7954b2e9bd6317ee95e64bfb
        //    We keep whichever exists and ensure the TypeORM name is present.
        await queryRunner.query(`
            DO $$ BEGIN
                -- Rename old constraint if it still exists with the legacy name
                IF EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conname = 'UQ_prescription_print_config_doctor'
                ) THEN
                    ALTER TABLE "prescription_print_config"
                        RENAME CONSTRAINT "UQ_prescription_print_config_doctor"
                        TO "UQ_1ac7954b2e9bd6317ee95e64bfb";
                END IF;
                -- Create with TypeORM name if neither exists
                IF NOT EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conname = 'UQ_1ac7954b2e9bd6317ee95e64bfb'
                ) THEN
                    ALTER TABLE "prescription_print_config"
                        ADD CONSTRAINT "UQ_1ac7954b2e9bd6317ee95e64bfb" UNIQUE ("doctorId");
                END IF;
            END $$;
        `);

        // ── 5. Normalise field unique constraint name ────────────────────────
        //    Old name: UQ_print_config_field_key
        //    TypeORM:  UQ_468ec597959fa88cbd01a919062
        await queryRunner.query(`
            DO $$ BEGIN
                IF EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conname = 'UQ_print_config_field_key'
                ) THEN
                    ALTER TABLE "prescription_print_config_field"
                        RENAME CONSTRAINT "UQ_print_config_field_key"
                        TO "UQ_468ec597959fa88cbd01a919062";
                END IF;
                IF NOT EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conname = 'UQ_468ec597959fa88cbd01a919062'
                ) THEN
                    ALTER TABLE "prescription_print_config_field"
                        ADD CONSTRAINT "UQ_468ec597959fa88cbd01a919062" UNIQUE ("configId", "fieldKey");
                END IF;
            END $$;
        `);

        // ── 6. Normalise FK constraint name ─────────────────────────────────
        //    Old name: FK_print_config_field_config
        //    TypeORM:  FK_891c45b2330e58236c9100b63d6
        await queryRunner.query(`
            DO $$ BEGIN
                IF EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conname = 'FK_print_config_field_config'
                ) THEN
                    ALTER TABLE "prescription_print_config_field"
                        RENAME CONSTRAINT "FK_print_config_field_config"
                        TO "FK_891c45b2330e58236c9100b63d6";
                END IF;
                IF NOT EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conname = 'FK_891c45b2330e58236c9100b63d6'
                ) THEN
                    ALTER TABLE "prescription_print_config_field"
                        ADD CONSTRAINT "FK_891c45b2330e58236c9100b63d6"
                        FOREIGN KEY ("configId")
                        REFERENCES "prescription_print_config"("id")
                        ON DELETE CASCADE ON UPDATE NO ACTION;
                END IF;
            END $$;
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "prescription_print_config"
                DROP COLUMN IF EXISTS "showLogo",
                DROP COLUMN IF EXISTS "secondaryColor",
                DROP COLUMN IF EXISTS "primaryColor"
        `);
        // Restore legacy constraint names
        await queryRunner.query(`
            DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UQ_1ac7954b2e9bd6317ee95e64bfb')
                THEN ALTER TABLE "prescription_print_config"
                    RENAME CONSTRAINT "UQ_1ac7954b2e9bd6317ee95e64bfb" TO "UQ_prescription_print_config_doctor";
                END IF;
                IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UQ_468ec597959fa88cbd01a919062')
                THEN ALTER TABLE "prescription_print_config_field"
                    RENAME CONSTRAINT "UQ_468ec597959fa88cbd01a919062" TO "UQ_print_config_field_key";
                END IF;
                IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_891c45b2330e58236c9100b63d6')
                THEN ALTER TABLE "prescription_print_config_field"
                    RENAME CONSTRAINT "FK_891c45b2330e58236c9100b63d6" TO "FK_print_config_field_config";
                END IF;
            END $$;
        `);
    }
}
