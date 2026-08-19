import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBranchIdToPrescription1782846508733
  implements MigrationInterface
{
  name = 'AddBranchIdToPrescription1782846508733';

  public async up(queryRunner: QueryRunner): Promise<void> {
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
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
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
  }
}
