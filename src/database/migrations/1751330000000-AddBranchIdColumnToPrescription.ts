import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBranchIdColumnToPrescription1751330000000
  implements MigrationInterface
{
  name = 'AddBranchIdColumnToPrescription1751330000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Check if column already exists (safe for re-runs)
    const columnExists = await queryRunner.query(`
            SELECT column_name FROM information_schema.columns 
            WHERE table_name = 'prescription' AND column_name = 'branch_id'
        `);

    if (columnExists.length === 0) {
      await queryRunner.query(
        `ALTER TABLE "prescription" ADD "branch_id" uuid`,
      );
      await queryRunner.query(
        `ALTER TABLE "prescription" ADD CONSTRAINT "FK_prescription_branch_id" FOREIGN KEY ("branch_id") REFERENCES "clinic_branch"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "prescription" DROP CONSTRAINT IF EXISTS "FK_prescription_branch_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "prescription" DROP COLUMN IF EXISTS "branch_id"`,
    );
  }
}
