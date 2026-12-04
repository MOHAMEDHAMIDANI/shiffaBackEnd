import { MigrationInterface, QueryRunner } from 'typeorm';

/** Per-doctor booking mode (APPOINTMENTS | QUEUE | BOTH); the branch's lives in appointmentPreferences. */
export class BookingMode1791700000003 implements MigrationInterface {
  name = 'BookingMode1791700000003';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE doctor_branch_associations ADD COLUMN IF NOT EXISTS booking_mode varchar(12) NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE doctor_branch_associations DROP COLUMN IF EXISTS booking_mode`);
  }
}
