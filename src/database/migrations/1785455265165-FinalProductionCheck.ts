import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migrates both clinic_staff.role and staff_assignment_role.role to share the
 * canonical Postgres enum type: staff_role_type_enum.
 *
 * Previously they had separate enum types with different names but the same values,
 * causing TypeORM to generate migrations that endlessly tried to rename them.
 * Adding enumName: 'staff_role_type_enum' to both Column decorators unifies them.
 */
export class FinalProductionCheck1785455265165 implements MigrationInterface {
  name = 'FinalProductionCheck1785455265165';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Idempotent defaults (no harm re-running)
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

    // Drop unique constraint temporarily (it references the column being changed)
    await queryRunner.query(
      `ALTER TABLE "staff_assignment_role" DROP CONSTRAINT IF EXISTS "UQ_e5c3e7a261df1063ee5bf66cd37"`,
    );

    // Create the canonical shared enum type (both tables will use this)
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'staff_role_type_enum') THEN
          CREATE TYPE "public"."staff_role_type_enum" AS ENUM('CLINIC_ADMIN', 'NURSE', 'RECEPTIONIST', 'LAB_TECHNICIAN', 'PHARMACIST', 'OTHER');
        END IF;
      END $$;
    `);

    // Migrate staff_assignment_role.role (currently staff_assignment_role_role_enum)
    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_name = 'staff_assignment_role' AND column_name = 'role'
                   AND udt_name != 'staff_role_type_enum') THEN
          ALTER TABLE "staff_assignment_role"
            ALTER COLUMN "role" TYPE "public"."staff_role_type_enum"
            USING "role"::"text"::"public"."staff_role_type_enum";
        END IF;
      END $$;
    `);

    // Migrate clinic_staff.role (currently staff_assignment_role_role_enum too, after last migration)
    await queryRunner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_name = 'clinic_staff' AND column_name = 'role'
                   AND udt_name != 'staff_role_type_enum') THEN
          ALTER TABLE "clinic_staff"
            ALTER COLUMN "role" TYPE "public"."staff_role_type_enum"
            USING "role"::"text"::"public"."staff_role_type_enum";
        END IF;
      END $$;
    `);

    // Drop the now-unused old type
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."staff_assignment_role_role_enum"`,
    );

    // Re-add unique constraint
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UQ_e5c3e7a261df1063ee5bf66cd37') THEN
          ALTER TABLE "staff_assignment_role" ADD CONSTRAINT "UQ_e5c3e7a261df1063ee5bf66cd37" UNIQUE ("staff_id", "role");
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "staff_assignment_role" DROP CONSTRAINT IF EXISTS "UQ_e5c3e7a261df1063ee5bf66cd37"`,
    );
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'staff_assignment_role_role_enum') THEN
          CREATE TYPE "public"."staff_assignment_role_role_enum" AS ENUM('CLINIC_ADMIN', 'NURSE', 'RECEPTIONIST', 'LAB_TECHNICIAN', 'PHARMACIST', 'OTHER');
        END IF;
      END $$;
    `);
    await queryRunner.query(
      `ALTER TABLE "staff_assignment_role" ALTER COLUMN "role" TYPE "public"."staff_assignment_role_role_enum" USING "role"::"text"::"public"."staff_assignment_role_role_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_staff" ALTER COLUMN "role" TYPE "public"."staff_assignment_role_role_enum" USING "role"::"text"::"public"."staff_assignment_role_role_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."staff_role_type_enum"`,
    );
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UQ_e5c3e7a261df1063ee5bf66cd37') THEN
          ALTER TABLE "staff_assignment_role" ADD CONSTRAINT "UQ_e5c3e7a261df1063ee5bf66cd37" UNIQUE ("staff_id", "role");
        END IF;
      END $$;
    `);
  }
}
