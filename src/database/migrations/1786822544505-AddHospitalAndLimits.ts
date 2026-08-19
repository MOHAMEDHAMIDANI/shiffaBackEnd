import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddHospitalAndLimits1786822544505 implements MigrationInterface {
  name = 'AddHospitalAndLimits1786822544505';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "subscription_plan" ADD "max_pharmacies" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "subscription_plan" ADD "max_laboratories" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "subscription_plan" ADD "max_radiologies" integer NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_plan_override" ADD "max_pharmacies" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_plan_override" ADD "max_laboratories" integer`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_plan_override" ADD "max_radiologies" integer`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."user_role_enum" RENAME TO "user_role_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."user_role_enum" AS ENUM('ADMIN', 'USER', 'PATIENT', 'DOCTOR', 'NURSE', 'CLINIC_ADMIN', 'CLINIC_OWNER', 'PHARMACIST', 'PHARMACY_TECHNICIAN', 'LAB_TECHNICIAN', 'RECEPTIONIST', 'SUPER_ADMIN', 'PHARMACY_OWNER', 'LAB_OWNER', 'RADIOLOGY_OWNER', 'RADIOLOGIST', 'RADIOLOGY_TECHNICIAN', 'HOSPITAL_OWNER', 'OTHER')`,
    );
    await queryRunner.query(
      `ALTER TABLE "user" ALTER COLUMN "role" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "user" ALTER COLUMN "role" TYPE "public"."user_role_enum" USING "role"::"text"::"public"."user_role_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user" ALTER COLUMN "role" SET DEFAULT 'USER'`,
    );
    await queryRunner.query(`DROP TYPE "public"."user_role_enum_old"`);
    await queryRunner.query(
      `ALTER TYPE "public"."subscription_plan_tier_enum" RENAME TO "subscription_plan_tier_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."subscription_plan_tier_enum" AS ENUM('SOLO', 'CLINIC', 'PHARMACY', 'LABORATORY', 'RADIOLOGY', 'HOSPITAL')`,
    );

    await queryRunner.query(`
            ALTER TABLE "subscription_plan" 
            ALTER COLUMN "tier" 
            TYPE "public"."subscription_plan_tier_enum" 
            USING (
                CASE 
                    WHEN "tier"::"text" = 'FREE' THEN 'SOLO'
                    WHEN "tier"::"text" = 'PREMIUM' THEN 'CLINIC'
                    WHEN "tier"::"text" = 'ENTERPRISE' THEN 'HOSPITAL'
                    ELSE "tier"::"text"
                END
            )::"public"."subscription_plan_tier_enum"
        `);

    await queryRunner.query(
      `DROP TYPE "public"."subscription_plan_tier_enum_old"`,
    );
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
    await queryRunner.query(
      `ALTER TYPE "public"."clinic_role_permissions_enum" RENAME TO "clinic_role_permissions_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."clinic_role_permissions_enum" AS ENUM('MANAGE_STAFF', 'MANAGE_SETTINGS', 'MANAGE_QUEUE', 'MANAGE_APPOINTMENTS', 'VIEW_MEDICAL_RECORDS', 'EDIT_MEDICAL_RECORDS', 'MANAGE_BILLING', 'MANAGE_STOCK', 'MANAGE_SCHEDULES', 'MANAGE_INPATIENT', 'USE_CHAT', 'MANAGE_LAB_ORDERS', 'UPDATE_LAB_RESULTS', 'MANAGE_PRESCRIPTIONS', 'DISPENSE_MEDICATION', 'MANAGE_PHARMACY_STOCK', 'MANAGE_IMAGING_ORDERS', 'UPLOAD_IMAGING_RESULTS')`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_role" ALTER COLUMN "permissions" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_role" ALTER COLUMN "permissions" TYPE "public"."clinic_role_permissions_enum"[] USING "permissions"::"text"::"public"."clinic_role_permissions_enum"[]`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_role" ALTER COLUMN "permissions" SET DEFAULT '{}'`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."clinic_role_permissions_enum_old"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_assignment_role" DROP CONSTRAINT "UQ_e5c3e7a261df1063ee5bf66cd37"`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."staff_role_type_enum" RENAME TO "staff_role_type_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."staff_role_type_enum" AS ENUM('CLINIC_ADMIN', 'NURSE', 'RECEPTIONIST', 'LAB_TECHNICIAN', 'PHARMACIST', 'PHARMACY_TECHNICIAN', 'RADIOLOGIST', 'RADIOLOGY_TECHNICIAN', 'OTHER')`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_assignment_role" ALTER COLUMN "role" TYPE "public"."staff_role_type_enum" USING "role"::"text"::"public"."staff_role_type_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_staff" ALTER COLUMN "role" TYPE "public"."staff_role_type_enum" USING "role"::"text"::"public"."staff_role_type_enum"`,
    );
    await queryRunner.query(`DROP TYPE "public"."staff_role_type_enum_old"`);
    await queryRunner.query(
      `ALTER TYPE "public"."clinic_staff_permissions_enum" RENAME TO "clinic_staff_permissions_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."clinic_staff_permissions_enum" AS ENUM('MANAGE_STAFF', 'MANAGE_SETTINGS', 'MANAGE_QUEUE', 'MANAGE_APPOINTMENTS', 'VIEW_MEDICAL_RECORDS', 'EDIT_MEDICAL_RECORDS', 'MANAGE_BILLING', 'MANAGE_STOCK', 'MANAGE_SCHEDULES', 'MANAGE_INPATIENT', 'USE_CHAT', 'MANAGE_LAB_ORDERS', 'UPDATE_LAB_RESULTS', 'MANAGE_PRESCRIPTIONS', 'DISPENSE_MEDICATION', 'MANAGE_PHARMACY_STOCK', 'MANAGE_IMAGING_ORDERS', 'UPLOAD_IMAGING_RESULTS')`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_staff" ALTER COLUMN "permissions" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_staff" ALTER COLUMN "permissions" TYPE "public"."clinic_staff_permissions_enum"[] USING "permissions"::"text"::"public"."clinic_staff_permissions_enum"[]`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_staff" ALTER COLUMN "permissions" SET DEFAULT '{}'`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."clinic_staff_permissions_enum_old"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_assignment_role" ADD CONSTRAINT "UQ_e5c3e7a261df1063ee5bf66cd37" UNIQUE ("staff_id", "role")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "staff_assignment_role" DROP CONSTRAINT "UQ_e5c3e7a261df1063ee5bf66cd37"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."clinic_staff_permissions_enum_old" AS ENUM('EDIT_MEDICAL_RECORDS', 'MANAGE_APPOINTMENTS', 'MANAGE_BILLING', 'MANAGE_INPATIENT', 'MANAGE_QUEUE', 'MANAGE_SCHEDULES', 'MANAGE_SETTINGS', 'MANAGE_STAFF', 'MANAGE_STOCK', 'USE_CHAT', 'VIEW_MEDICAL_RECORDS')`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_staff" ALTER COLUMN "permissions" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_staff" ALTER COLUMN "permissions" TYPE "public"."clinic_staff_permissions_enum_old"[] USING "permissions"::"text"::"public"."clinic_staff_permissions_enum_old"[]`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_staff" ALTER COLUMN "permissions" SET DEFAULT '{}'`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."clinic_staff_permissions_enum"`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."clinic_staff_permissions_enum_old" RENAME TO "clinic_staff_permissions_enum"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."staff_role_type_enum_old" AS ENUM('CLINIC_ADMIN', 'LAB_TECHNICIAN', 'NURSE', 'OTHER', 'PHARMACIST', 'RECEPTIONIST')`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_staff" ALTER COLUMN "role" TYPE "public"."staff_role_type_enum_old" USING "role"::"text"::"public"."staff_role_type_enum_old"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_assignment_role" ALTER COLUMN "role" TYPE "public"."staff_role_type_enum_old" USING "role"::"text"::"public"."staff_role_type_enum_old"`,
    );
    await queryRunner.query(`DROP TYPE "public"."staff_role_type_enum"`);
    await queryRunner.query(
      `ALTER TYPE "public"."staff_role_type_enum_old" RENAME TO "staff_role_type_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_assignment_role" ADD CONSTRAINT "UQ_e5c3e7a261df1063ee5bf66cd37" UNIQUE ("staff_id", "role")`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."clinic_role_permissions_enum_old" AS ENUM('EDIT_MEDICAL_RECORDS', 'MANAGE_APPOINTMENTS', 'MANAGE_BILLING', 'MANAGE_INPATIENT', 'MANAGE_QUEUE', 'MANAGE_SCHEDULES', 'MANAGE_SETTINGS', 'MANAGE_STAFF', 'MANAGE_STOCK', 'USE_CHAT', 'VIEW_MEDICAL_RECORDS')`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_role" ALTER COLUMN "permissions" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_role" ALTER COLUMN "permissions" TYPE "public"."clinic_role_permissions_enum_old"[] USING "permissions"::"text"::"public"."clinic_role_permissions_enum_old"[]`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_role" ALTER COLUMN "permissions" SET DEFAULT '{}'`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."clinic_role_permissions_enum"`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."clinic_role_permissions_enum_old" RENAME TO "clinic_role_permissions_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_quiet_hours" ALTER COLUMN "endTime" SET DEFAULT '07:00:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_quiet_hours" ALTER COLUMN "startTime" SET DEFAULT '22:00:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_day" ALTER COLUMN "slotDuration" SET DEFAULT '00:30:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_availability" ALTER COLUMN "slotDuration" SET DEFAULT '00:30:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_branch" ALTER COLUMN "appointmentDuration" SET DEFAULT '00:30:00'`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."subscription_plan_tier_enum_old" AS ENUM('CLINIC', 'ENTERPRISE', 'FREE', 'LABORATORY', 'PHARMACY', 'PREMIUM', 'RADIOLOGY', 'SOLO')`,
    );

    await queryRunner.query(`
            ALTER TABLE "subscription_plan" 
            ALTER COLUMN "tier" 
            TYPE "public"."subscription_plan_tier_enum_old" 
            USING (
                CASE 
                    WHEN "tier"::"text" = 'HOSPITAL' THEN 'ENTERPRISE'
                    ELSE "tier"::"text"
                END
            )::"public"."subscription_plan_tier_enum_old"
        `);

    await queryRunner.query(`DROP TYPE "public"."subscription_plan_tier_enum"`);
    await queryRunner.query(
      `ALTER TYPE "public"."subscription_plan_tier_enum_old" RENAME TO "subscription_plan_tier_enum"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."user_role_enum_old" AS ENUM('ADMIN', 'CLINIC_ADMIN', 'CLINIC_OWNER', 'DOCTOR', 'LAB_OWNER', 'LAB_TECHNICIAN', 'NURSE', 'OTHER', 'PATIENT', 'PHARMACIST', 'PHARMACY_OWNER', 'RADIOLOGIST', 'RADIOLOGY_OWNER', 'RADIOLOGY_TECHNICIAN', 'RECEPTIONIST', 'SUPER_ADMIN', 'USER')`,
    );
    await queryRunner.query(
      `ALTER TABLE "user" ALTER COLUMN "role" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "user" ALTER COLUMN "role" TYPE "public"."user_role_enum_old" USING "role"::"text"::"public"."user_role_enum_old"`,
    );
    await queryRunner.query(
      `ALTER TABLE "user" ALTER COLUMN "role" SET DEFAULT 'USER'`,
    );
    await queryRunner.query(`DROP TYPE "public"."user_role_enum"`);
    await queryRunner.query(
      `ALTER TYPE "public"."user_role_enum_old" RENAME TO "user_role_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_plan_override" DROP COLUMN "max_radiologies"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_plan_override" DROP COLUMN "max_laboratories"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_plan_override" DROP COLUMN "max_pharmacies"`,
    );
    await queryRunner.query(
      `ALTER TABLE "subscription_plan" DROP COLUMN "max_radiologies"`,
    );
    await queryRunner.query(
      `ALTER TABLE "subscription_plan" DROP COLUMN "max_laboratories"`,
    );
    await queryRunner.query(
      `ALTER TABLE "subscription_plan" DROP COLUMN "max_pharmacies"`,
    );
  }
}
