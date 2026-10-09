import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAttachmentUrlToDoctorAndStaffLeave1789700000004
  implements MigrationInterface
{
  name = 'AddAttachmentUrlToDoctorAndStaffLeave1789700000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "doctor_leave_request" ADD COLUMN IF NOT EXISTS "attachmentUrl" text DEFAULT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_leave" ADD COLUMN IF NOT EXISTS "attachmentUrl" text DEFAULT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "doctor_leave_request" DROP COLUMN IF EXISTS "attachmentUrl"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_leave" DROP COLUMN IF EXISTS "attachmentUrl"`,
    );
  }
}
