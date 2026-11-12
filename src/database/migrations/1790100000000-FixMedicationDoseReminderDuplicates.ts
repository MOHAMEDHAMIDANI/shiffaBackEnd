import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The dose-reminder cron runs every minute over a 0–6 minute window and could
 * notify the same dose up to ~7 times. The service now "claims" a dose by
 * setting `notifiedAt` on a unique (reminderId, scheduledFor) log row.
 *
 * 1. Remove duplicate log rows, keeping the most meaningful one per dose
 *    (a non-PENDING status first, then the most recently updated).
 * 2. Add `notifiedAt` and the unique index.
 */
export class FixMedicationDoseReminderDuplicates1790100000000
  implements MigrationInterface
{
  name = 'FixMedicationDoseReminderDuplicates1790100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM "medication_log" ml
      USING (
        SELECT "id",
               ROW_NUMBER() OVER (
                 PARTITION BY "reminderId", "scheduledFor"
                 ORDER BY ("status" <> 'PENDING') DESC, "updatedAt" DESC
               ) AS rn
        FROM "medication_log"
      ) d
      WHERE ml."id" = d."id" AND d.rn > 1
    `);

    await queryRunner.query(`
      ALTER TABLE "medication_log"
        ADD COLUMN IF NOT EXISTS "notifiedAt" TIMESTAMP WITH TIME ZONE
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_medication_log_reminder_scheduled"
        ON "medication_log" ("reminderId", "scheduledFor")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_medication_log_reminder_scheduled"`,
    );
    await queryRunner.query(
      `ALTER TABLE "medication_log" DROP COLUMN IF EXISTS "notifiedAt"`,
    );
  }
}
