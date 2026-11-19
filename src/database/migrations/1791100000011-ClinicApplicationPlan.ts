import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Join-us applications keep the whole plan the facility picked: its type, the
 * internal departments added to a clinic or hospital, and how many staff
 * accounts it needs (doctors were already stored in "doctorsCount").
 */
export class ClinicApplicationPlan1791100000011 implements MigrationInterface {
  name = 'ClinicApplicationPlan1791100000011';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "clinic_applications" ADD COLUMN IF NOT EXISTS "facilityType" varchar(30)`);
    await q.query(`ALTER TABLE "clinic_applications" ADD COLUMN IF NOT EXISTS "staffCount" integer`);
    await q.query(`ALTER TABLE "clinic_applications" ADD COLUMN IF NOT EXISTS "departments" jsonb`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "clinic_applications" DROP COLUMN IF EXISTS "departments"`);
    await q.query(`ALTER TABLE "clinic_applications" DROP COLUMN IF EXISTS "staffCount"`);
    await q.query(`ALTER TABLE "clinic_applications" DROP COLUMN IF EXISTS "facilityType"`);
  }
}
