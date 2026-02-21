import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMissingBranchToAppointmentSlot1708481000000 implements MigrationInterface {
  name = 'AddMissingBranchToAppointmentSlot1708481000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Check if column exists first to avoid errors if it was partially added
    const table = await queryRunner.getTable('appointment_slot');
    const hasBranchId = table?.columns.find(c => c.name === 'branch_id');

    if (!hasBranchId) {
      await queryRunner.query(`ALTER TABLE "appointment_slot" ADD "branch_id" uuid`);
      await queryRunner.query(`
        ALTER TABLE "appointment_slot"
        ADD CONSTRAINT "FK_appointment_slot_branch"
        FOREIGN KEY ("branch_id")
        REFERENCES "clinic_branch"("id") ON DELETE SET NULL
      `);
      await queryRunner.query(`CREATE INDEX "IDX_appointment_slot_branch_id" ON "appointment_slot" ("branch_id")`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "appointment_slot" DROP CONSTRAINT "FK_appointment_slot_branch"`);
    await queryRunner.query(`DROP INDEX "IDX_appointment_slot_branch_id"`);
    await queryRunner.query(`ALTER TABLE "appointment_slot" DROP COLUMN "branch_id"`);
  }
}
