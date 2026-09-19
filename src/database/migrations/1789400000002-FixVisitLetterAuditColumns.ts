import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixVisitLetterAuditColumns1789400000002
  implements MigrationInterface
{
  name = 'FixVisitLetterAuditColumns1789400000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "visit_letter"
        ADD COLUMN IF NOT EXISTS "created_by_id" uuid,
        ADD COLUMN IF NOT EXISTS "updated_by_id" uuid;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "visit_letter"
        DROP COLUMN IF EXISTS "updated_by_id",
        DROP COLUMN IF EXISTS "created_by_id";
    `);
  }
}
