import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFacilityHierarchyAndMultiRole1785360000001
  implements MigrationInterface
{
  name = 'AddFacilityHierarchyAndMultiRole1785360000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ─────────────────────────────────────────────────────────────
    // 1. CLINIC HIERARCHY — parent_clinic_id (self-referencing)
    // ─────────────────────────────────────────────────────────────
    await queryRunner.query(`
      ALTER TABLE "clinic" ADD COLUMN IF NOT EXISTS "parent_clinic_id" uuid
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_clinic_parent_clinic_id'
        ) THEN
          ALTER TABLE "clinic"
            ADD CONSTRAINT "FK_clinic_parent_clinic_id"
            FOREIGN KEY ("parent_clinic_id")
            REFERENCES "clinic"("id")
            ON DELETE SET NULL;
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_clinic_parent_clinic_id"
        ON "clinic" ("parent_clinic_id")
    `);

    // ─────────────────────────────────────────────────────────────
    // 2. FACILITY OWNERSHIP — unified ownership table
    // ─────────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "facility_ownership" (
        "id"         uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id"    uuid NOT NULL,
        "clinic_id"  uuid NOT NULL,
        "is_active"  boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_facility_ownership" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_facility_ownership_user_clinic" UNIQUE ("user_id", "clinic_id"),
        CONSTRAINT "FK_facility_ownership_user"
          FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_facility_ownership_clinic"
          FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_facility_ownership_user_id"
        ON "facility_ownership" ("user_id")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_facility_ownership_clinic_id"
        ON "facility_ownership" ("clinic_id")
    `);

    // ─────────────────────────────────────────────────────────────
    // 3. DATA SEED — port existing clinic_owner rows → facility_ownership
    //    Uses ON CONFLICT DO NOTHING so re-runs are safe.
    // ─────────────────────────────────────────────────────────────
    await queryRunner.query(`
      INSERT INTO "facility_ownership" ("user_id", "clinic_id")
      SELECT co."user_id", c."id"
      FROM   "clinic_owner" co
      JOIN   "clinic"       c  ON c."owner_id" = co."id"
      WHERE  c."owner_id" IS NOT NULL
      ON CONFLICT ("user_id", "clinic_id") DO NOTHING
    `);

    // ─────────────────────────────────────────────────────────────
    // 4. STAFF_ASSIGNMENT_ROLE — multi-role per staff member
    // ─────────────────────────────────────────────────────────────
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "staff_assignment_role" (
        "id"         uuid NOT NULL DEFAULT uuid_generate_v4(),
        "staff_id"   uuid NOT NULL,
        "role"       "public"."clinic_staff_role_enum" NOT NULL,
        "is_primary" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_staff_assignment_role" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_staff_assignment_role_staff_role" UNIQUE ("staff_id", "role"),
        CONSTRAINT "FK_staff_assignment_role_staff"
          FOREIGN KEY ("staff_id") REFERENCES "clinic_staff"("id") ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_staff_assignment_role_staff_id"
        ON "staff_assignment_role" ("staff_id")
    `);

    // ─────────────────────────────────────────────────────────────
    // 5. DATA SEED — port clinic_staff.role → staff_assignment_role
    //    Marks the existing role as the primary role.
    // ─────────────────────────────────────────────────────────────
    await queryRunner.query(`
      INSERT INTO "staff_assignment_role" ("staff_id", "role", "is_primary")
      SELECT cs."id", cs."role", true
      FROM   "clinic_staff" cs
      WHERE  cs."role" IS NOT NULL
      ON CONFLICT ("staff_id", "role") DO NOTHING
    `);

    // ─────────────────────────────────────────────────────────────
    // 6. DOCTOR LEAVE — assignment-scoped leave column
    // ─────────────────────────────────────────────────────────────
    await queryRunner.query(`
      ALTER TABLE "doctor_leave_request"
        ADD COLUMN IF NOT EXISTS "staff_assignment_id" uuid
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_doctor_leave_staff_assignment'
        ) THEN
          ALTER TABLE "doctor_leave_request"
            ADD CONSTRAINT "FK_doctor_leave_staff_assignment"
            FOREIGN KEY ("staff_assignment_id")
            REFERENCES "clinic_staff"("id")
            ON DELETE SET NULL;
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_doctor_leave_staff_assignment_id"
        ON "doctor_leave_request" ("staff_assignment_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Reverse in exact opposite order

    // 6
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_doctor_leave_staff_assignment_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_leave_request" DROP CONSTRAINT IF EXISTS "FK_doctor_leave_staff_assignment"`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_leave_request" DROP COLUMN IF EXISTS "staff_assignment_id"`,
    );

    // 4 + 5 (data was seeded, table drop removes it)
    await queryRunner.query(`DROP TABLE IF EXISTS "staff_assignment_role"`);

    // 2 + 3 (data was seeded, table drop removes it)
    await queryRunner.query(`DROP TABLE IF EXISTS "facility_ownership"`);

    // 1
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_clinic_parent_clinic_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic" DROP CONSTRAINT IF EXISTS "FK_clinic_parent_clinic_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic" DROP COLUMN IF EXISTS "parent_clinic_id"`,
    );
  }
}
