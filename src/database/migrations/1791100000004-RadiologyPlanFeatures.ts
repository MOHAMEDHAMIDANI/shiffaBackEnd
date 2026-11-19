import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RIS v2 phase 2: the Radiology plan had maxDoctors = 0 and medical_records /
 * queue_management / doctor_management off. Plan filtering then removed
 * VIEW_MEDICAL_RECORDS from every radiology staff member and a center could not
 * add a single radiologist (doctor). Fix existing plan rows.
 */
export class RadiologyPlanFeatures1791100000004 implements MigrationInterface {
  name = 'RadiologyPlanFeatures1791100000004';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `UPDATE "subscription_plan"
         SET "max_doctors" = GREATEST("max_doctors", 10),
             "features" = COALESCE("features", '{}'::jsonb)
               || '{"medical_records": true, "queue_management": true, "doctor_management": true}'::jsonb
       WHERE "tier"::text = 'RADIOLOGY'`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `UPDATE "subscription_plan"
         SET "max_doctors" = 0,
             "features" = COALESCE("features", '{}'::jsonb)
               || '{"medical_records": false, "queue_management": false, "doctor_management": false}'::jsonb
       WHERE "tier"::text = 'RADIOLOGY'`,
    );
  }
}
