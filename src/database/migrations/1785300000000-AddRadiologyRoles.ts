import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRadiologyRoles1785300000000 implements MigrationInterface {
  name = 'AddRadiologyRoles1785300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Postgres: ALTER TYPE to add new enum values
    await queryRunner.query(
      `ALTER TYPE "public"."user_role_enum" ADD VALUE IF NOT EXISTS 'RADIOLOGY_OWNER'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."user_role_enum" ADD VALUE IF NOT EXISTS 'RADIOLOGIST'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."user_role_enum" ADD VALUE IF NOT EXISTS 'RADIOLOGY_TECHNICIAN'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Postgres does not support removing enum values directly.
    // To fully roll back, recreate the enum without these values:
    await queryRunner.query(`
      ALTER TABLE "user" ALTER COLUMN "role" TYPE VARCHAR(100);
    `);
    await queryRunner.query(`DROP TYPE IF EXISTS "user_role_enum_new"`);
    await queryRunner.query(`
      CREATE TYPE "user_role_enum_new" AS ENUM (
        'ADMIN','USER','PATIENT','DOCTOR','NURSE','CLINIC_ADMIN','CLINIC_OWNER',
        'PHARMACIST','LAB_TECHNICIAN','RECEPTIONIST','SUPER_ADMIN',
        'PHARMACY_OWNER','LAB_OWNER','OTHER'
      )
    `);
    await queryRunner.query(`
      ALTER TABLE "user" 
        ALTER COLUMN "role" TYPE "user_role_enum_new" 
        USING "role"::"text"::"user_role_enum_new"
    `);
    await queryRunner.query(`DROP TYPE "user_role_enum"`);
    await queryRunner.query(
      `ALTER TYPE "user_role_enum_new" RENAME TO "user_role_enum"`,
    );
  }
}
