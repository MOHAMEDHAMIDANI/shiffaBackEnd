import { MigrationInterface, QueryRunner } from 'typeorm';

export class SyncProductionSchema1781996725088 implements MigrationInterface {
  name = 'SyncProductionSchema1781996725088';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "medical_document" RENAME COLUMN "uploaderId" TO "uploader_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_branch" ALTER COLUMN "appointmentDuration" SET DEFAULT '30 minutes'`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_availability" ALTER COLUMN "slotDuration" SET DEFAULT '30 minutes'`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_availability" ALTER COLUMN "breakStartTime" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_availability" ALTER COLUMN "breakEndTime" DROP NOT NULL`,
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
      `ALTER TABLE "medical_document" ADD CONSTRAINT "FK_fa67bcf90b2a83baaaa62bcaa18" FOREIGN KEY ("uploader_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "medical_document" DROP CONSTRAINT "FK_fa67bcf90b2a83baaaa62bcaa18"`,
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
      `ALTER TABLE "doctor_availability" ALTER COLUMN "breakEndTime" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_availability" ALTER COLUMN "breakStartTime" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_availability" ALTER COLUMN "slotDuration" SET DEFAULT '00:30:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_branch" ALTER COLUMN "appointmentDuration" SET DEFAULT '00:30:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" RENAME COLUMN "uploader_id" TO "uploaderId"`,
    );
  }
}
