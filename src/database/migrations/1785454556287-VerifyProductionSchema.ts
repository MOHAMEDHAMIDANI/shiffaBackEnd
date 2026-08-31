import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Production-readiness cleanup migration.
 *
 * Safely handles:
 *  - Dropping stale camelCase columns on lab_result (left over from deprecated laboratory module)
 *  - Migrating the old clinic_staff_role_enum → staff_assignment_role_role_enum for both
 *    clinic_staff.role and staff_assignment_role.role
 *  - Recreating indexes/FKs with canonical names
 *
 * All DROP statements use IF EXISTS to be safe against already-applied renames.
 */
export class VerifyProductionSchema1785454556287 implements MigrationInterface {
  name = 'VerifyProductionSchema1785454556287';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ── 1. Drop stale old-style constraints (IF EXISTS — safe if already gone) ─────────────
    await queryRunner.query(
      `ALTER TABLE "clinic" DROP CONSTRAINT IF EXISTS "FK_clinic_parent_clinic_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_08619a427d9cc70a0721e747906"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_assignment_role" DROP CONSTRAINT IF EXISTS "FK_staff_assignment_role_staff"`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_leave_request" DROP CONSTRAINT IF EXISTS "FK_doctor_leave_staff_assignment"`,
    );
    await queryRunner.query(
      `ALTER TABLE "facility_ownership" DROP CONSTRAINT IF EXISTS "FK_facility_ownership_user"`,
    );
    await queryRunner.query(
      `ALTER TABLE "facility_ownership" DROP CONSTRAINT IF EXISTS "FK_facility_ownership_clinic"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_assignment_role" DROP CONSTRAINT IF EXISTS "UQ_staff_assignment_role_staff_role"`,
    );
    await queryRunner.query(
      `ALTER TABLE "facility_ownership" DROP CONSTRAINT IF EXISTS "UQ_facility_ownership_user_clinic"`,
    );

    // ── 2. Drop stale old-style indexes (IF EXISTS) ────────────────────────────────────────
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_clinic_parent_clinic_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_08619a427d9cc70a0721e74790"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_staff_assignment_role_staff_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_doctor_leave_staff_assignment_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_facility_ownership_user_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_facility_ownership_clinic_id"`,
    );

    // ── 3. Drop stale lab_result columns (from deprecated laboratory module) ────────────────
    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_name='lab_result' AND column_name='lab_request_id') THEN
          ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_08619a427d9cc70a0721e747906";
          ALTER TABLE "lab_result" DROP COLUMN "lab_request_id";
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_name='lab_result' AND column_name='hasCriticalValues') THEN
          ALTER TABLE "lab_result" DROP COLUMN "hasCriticalValues";
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_name='lab_result' AND column_name='createdAt') THEN
          ALTER TABLE "lab_result" DROP COLUMN "createdAt";
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_name='lab_result' AND column_name='updatedAt') THEN
          ALTER TABLE "lab_result" DROP COLUMN "updatedAt";
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_name='lab_result' AND column_name='pdfUrl') THEN
          ALTER TABLE "lab_result" DROP COLUMN "pdfUrl";
        END IF;
      END $$;
    `);

    // ── 4. Interval defaults (idempotent SET DEFAULT) ─────────────────────────────────────
    await queryRunner.query(
      `ALTER TABLE "clinic_branch" ALTER COLUMN "appointmentDuration" SET DEFAULT '30 minutes'`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_availability" ALTER COLUMN "slotDuration" SET DEFAULT '30 minutes'`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_day" ALTER COLUMN "slotDuration" SET DEFAULT '30 minutes'`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_quiet_hours" ALTER COLUMN "startTime" SET DEFAULT '22:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_quiet_hours" ALTER COLUMN "endTime" SET DEFAULT '07:00'`,
    );

    // ── 5. Migrate role enum ──────────────────────────────────────────────────────────────
    // Only do this if the old type still exists
    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'clinic_staff_role_enum') THEN
          ALTER TYPE "public"."clinic_staff_role_enum" RENAME TO "clinic_staff_role_enum_old";
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'staff_assignment_role_role_enum') THEN
          CREATE TYPE "public"."staff_assignment_role_role_enum" AS ENUM('CLINIC_ADMIN', 'NURSE', 'RECEPTIONIST', 'LAB_TECHNICIAN', 'PHARMACIST', 'OTHER');
        END IF;
      END $$;
    `);

    // Migrate staff_assignment_role.role if it still uses the old type
    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'staff_assignment_role'
            AND column_name = 'role'
            AND udt_name = 'clinic_staff_role_enum_old'
        ) THEN
          ALTER TABLE "staff_assignment_role"
            ALTER COLUMN "role" TYPE "public"."staff_assignment_role_role_enum"
            USING "role"::"text"::"public"."staff_assignment_role_role_enum";
        END IF;
      END $$;
    `);

    // Migrate clinic_staff.role if it still uses the old type
    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'clinic_staff'
            AND column_name = 'role'
            AND udt_name = 'clinic_staff_role_enum_old'
        ) THEN
          ALTER TABLE "clinic_staff"
            ALTER COLUMN "role" TYPE "public"."staff_assignment_role_role_enum"
            USING "role"::"text"::"public"."staff_assignment_role_role_enum";
        END IF;
      END $$;
    `);

    // Now safe to drop the old type
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."clinic_staff_role_enum_old"`,
    );

    // ── 6. Create canonical indexes (IF NOT EXISTS) ────────────────────────────────────────
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_9f8f46491725c0373282e7dce6" ON "clinic" ("parent_clinic_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_b629b2290c7a53769193ecad83" ON "staff_assignment_role" ("staff_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_994c7437652912b08987cd96b8" ON "facility_ownership" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_be04e3d03585743b2eee3d4f22" ON "facility_ownership" ("clinic_id") `,
    );

    // ── 7. Add canonical unique constraints (skip if already exists) ───────────────────────
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UQ_e5c3e7a261df1063ee5bf66cd37') THEN
          ALTER TABLE "staff_assignment_role" ADD CONSTRAINT "UQ_e5c3e7a261df1063ee5bf66cd37" UNIQUE ("staff_id", "role");
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UQ_bc514f47676248ef312eb4947f8') THEN
          ALTER TABLE "facility_ownership" ADD CONSTRAINT "UQ_bc514f47676248ef312eb4947f8" UNIQUE ("user_id", "clinic_id");
        END IF;
      END $$;
    `);

    // ── 8. Add canonical foreign keys (skip if already exists) ────────────────────────────
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_9f8f46491725c0373282e7dce63') THEN
          ALTER TABLE "clinic" ADD CONSTRAINT "FK_9f8f46491725c0373282e7dce63"
            FOREIGN KEY ("parent_clinic_id") REFERENCES "clinic"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_b629b2290c7a53769193ecad83f') THEN
          ALTER TABLE "staff_assignment_role" ADD CONSTRAINT "FK_b629b2290c7a53769193ecad83f"
            FOREIGN KEY ("staff_id") REFERENCES "clinic_staff"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_50661ea4b1c2cdac98bfb5fc819') THEN
          ALTER TABLE "doctor_leave_request" ADD CONSTRAINT "FK_50661ea4b1c2cdac98bfb5fc819"
            FOREIGN KEY ("staff_assignment_id") REFERENCES "clinic_staff"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_994c7437652912b08987cd96b88') THEN
          ALTER TABLE "facility_ownership" ADD CONSTRAINT "FK_994c7437652912b08987cd96b88"
            FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_be04e3d03585743b2eee3d4f226') THEN
          ALTER TABLE "facility_ownership" ADD CONSTRAINT "FK_be04e3d03585743b2eee3d4f226"
            FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "facility_ownership" DROP CONSTRAINT IF EXISTS "FK_be04e3d03585743b2eee3d4f226"`,
    );
    await queryRunner.query(
      `ALTER TABLE "facility_ownership" DROP CONSTRAINT IF EXISTS "FK_994c7437652912b08987cd96b88"`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_leave_request" DROP CONSTRAINT IF EXISTS "FK_50661ea4b1c2cdac98bfb5fc819"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_assignment_role" DROP CONSTRAINT IF EXISTS "FK_b629b2290c7a53769193ecad83f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic" DROP CONSTRAINT IF EXISTS "FK_9f8f46491725c0373282e7dce63"`,
    );
    await queryRunner.query(
      `ALTER TABLE "facility_ownership" DROP CONSTRAINT IF EXISTS "UQ_bc514f47676248ef312eb4947f8"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_assignment_role" DROP CONSTRAINT IF EXISTS "UQ_e5c3e7a261df1063ee5bf66cd37"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_be04e3d03585743b2eee3d4f22"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_994c7437652912b08987cd96b8"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_b629b2290c7a53769193ecad83"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_9f8f46491725c0373282e7dce6"`,
    );
  }
}
