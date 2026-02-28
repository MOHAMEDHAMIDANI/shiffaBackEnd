import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateClinicStaffTables1708480000000 implements MigrationInterface {
  name = 'CreateClinicStaffTables1708480000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Create enum types
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "staff_role_type" AS ENUM ('CLINIC_ADMIN','NURSE','RECEPTIONIST','LAB_TECHNICIAN','PHARMACIST','OTHER');
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "staff_permission" AS ENUM ('MANAGE_STAFF','MANAGE_SETTINGS','MANAGE_QUEUE','MANAGE_APPOINTMENTS','VIEW_MEDICAL_RECORDS','EDIT_MEDICAL_RECORDS','MANAGE_BILLING','MANAGE_STOCK');
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "staff_status" AS ENUM ('ACTIVE','INACTIVE','SUSPENDED','ON_LEAVE');
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "employment_type" AS ENUM ('FULL_TIME','PART_TIME','CONTRACT','INTERN');
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);

    // DaysOfTheWeek enum should already exist, but create if missing
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "DaysOfTheWeek" AS ENUM ('SUNDAY','MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY');
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);

    // leave_type and leave_request_status should already exist, but create if missing
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "leave_type" AS ENUM ('SICK','VACATION','PERSONAL','EMERGENCY','CONFERENCE');
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "leave_request_status" AS ENUM ('PENDING','APPROVED','REJECTED','CANCELLED');
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);

    // 2. Create clinic_staff table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "clinic_staff" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "branch_id" uuid,
        "role" "staff_role_type" NOT NULL,
        "permissions" "staff_permission" array NOT NULL DEFAULT '{}',
        "status" "staff_status" NOT NULL DEFAULT 'ACTIVE',
        "employmentType" "employment_type" NOT NULL DEFAULT 'FULL_TIME',
        "hiredAt" TIMESTAMP WITH TIME ZONE,
        "baseSalary" numeric(10,2),
        "hourlyRate" numeric(10,2),
        "notes" text,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_clinic_staff" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_clinic_staff_clinic_user" UNIQUE ("clinic_id", "user_id"),
        CONSTRAINT "FK_clinic_staff_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_clinic_staff_user" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_clinic_staff_branch" FOREIGN KEY ("branch_id") REFERENCES "clinic_branch"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_clinic_staff_clinic_id" ON "clinic_staff" ("clinic_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_clinic_staff_user_id" ON "clinic_staff" ("user_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_clinic_staff_branch_id" ON "clinic_staff" ("branch_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_clinic_staff_clinic_status" ON "clinic_staff" ("clinic_id", "status")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_clinic_staff_branch_status" ON "clinic_staff" ("branch_id", "status")`);

    // 3. Create staff_schedule table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "staff_schedule" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "staff_id" uuid NOT NULL,
        "dayOfWeek" "DaysOfTheWeek" NOT NULL,
        "isWorkingDay" boolean NOT NULL DEFAULT true,
        "startTime" TIME,
        "endTime" TIME,
        "breakStartTime" TIME,
        "breakEndTime" TIME,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_staff_schedule" PRIMARY KEY ("id"),
        CONSTRAINT "FK_staff_schedule_staff" FOREIGN KEY ("staff_id") REFERENCES "clinic_staff"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_staff_schedule_staff_id" ON "staff_schedule" ("staff_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_staff_schedule_staff_day" ON "staff_schedule" ("staff_id", "dayOfWeek")`);

    // 4. Create staff_leave table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "staff_leave" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "staff_id" uuid NOT NULL,
        "startDate" TIMESTAMP WITH TIME ZONE NOT NULL,
        "endDate" TIMESTAMP WITH TIME ZONE NOT NULL,
        "leaveType" "leave_type" NOT NULL,
        "status" "leave_request_status" NOT NULL DEFAULT 'PENDING',
        "reason" text,
        "approved_by_id" uuid,
        "rejectionReason" text,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_staff_leave" PRIMARY KEY ("id"),
        CONSTRAINT "FK_staff_leave_staff" FOREIGN KEY ("staff_id") REFERENCES "clinic_staff"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_staff_leave_approved_by" FOREIGN KEY ("approved_by_id") REFERENCES "user"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_staff_leave_staff_id" ON "staff_leave" ("staff_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_staff_leave_staff_status" ON "staff_leave" ("staff_id", "status")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "staff_leave"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "staff_schedule"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "clinic_staff"`);
    // Don't drop shared enums as they might be used elsewhere
  }
}
