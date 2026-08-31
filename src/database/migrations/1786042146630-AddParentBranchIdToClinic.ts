import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddParentBranchIdToClinic1786042146630
  implements MigrationInterface
{
  name = 'AddParentBranchIdToClinic1786042146630';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('clinic');
    if (!table?.findColumnByName('parent_branch_id')) {
      await queryRunner.query(
        `ALTER TABLE "clinic" ADD "parent_branch_id" uuid`,
      );
    }

    const hasIndex = table?.indices.find((i) =>
      i.columnNames.includes('parent_branch_id'),
    );
    if (!hasIndex) {
      await queryRunner.query(
        `CREATE INDEX "IDX_e9c8a264172736ce81e6e1f029" ON "clinic" ("parent_branch_id") `,
      );
    }

    const hasFk = table?.foreignKeys.find((fk) =>
      fk.columnNames.includes('parent_branch_id'),
    );
    if (!hasFk) {
      await queryRunner.query(
        `ALTER TABLE "clinic" ADD CONSTRAINT "FK_e9c8a264172736ce81e6e1f029d" FOREIGN KEY ("parent_branch_id") REFERENCES "clinic_branch"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "clinic" DROP CONSTRAINT "FK_e9c8a264172736ce81e6e1f029d"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e9c8a264172736ce81e6e1f029"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic" DROP COLUMN "parent_branch_id"`,
    );
  }
}
