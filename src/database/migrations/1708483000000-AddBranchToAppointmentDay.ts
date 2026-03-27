import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBranchToAppointmentDay1708483000000 implements MigrationInterface {
  name = 'AddBranchToAppointmentDay1708483000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Check if branch_id already exists (idempotency)
    const table = await queryRunner.getTable('appointment_day');
    const hasBranchId = table?.columns.find(c => c.name === 'branch_id');

    if (!hasBranchId) {
      await queryRunner.query(`ALTER TABLE "appointment_day" ADD "branch_id" uuid`);
      await queryRunner.query(`
        ALTER TABLE "appointment_day"
        ADD CONSTRAINT "FK_appointment_day_branch"
        FOREIGN KEY ("branch_id")
        REFERENCES "clinic_branch"("id") ON DELETE SET NULL
      `);
      await queryRunner.query(`CREATE INDEX "IDX_appointment_day_branch_id" ON "appointment_day" ("branch_id")`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('appointment_day');
    const hasBranchId = table?.columns.find(c => c.name === 'branch_id');

    if (hasBranchId) {
      await queryRunner.query(`ALTER TABLE "appointment_day" DROP CONSTRAINT "FK_appointment_day_branch"`);
      await queryRunner.query(`DROP INDEX "IDX_appointment_day_branch_id"`);
      await queryRunner.query(`ALTER TABLE "appointment_day" DROP COLUMN "branch_id"`);
    }
  }
}
