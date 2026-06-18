import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateStaffBranchAssociations1774800000000
  implements MigrationInterface
{
  name = 'CreateStaffBranchAssociations1774800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "staff_branch_associations" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "staff_id" uuid NOT NULL,
        "branch_id" uuid NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_staff_branch_associations" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_staff_branch_staff_branch" UNIQUE ("staff_id", "branch_id")
      )
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_staff_branch_staff'
        ) THEN
          ALTER TABLE "staff_branch_associations"
            ADD CONSTRAINT "FK_staff_branch_staff"
            FOREIGN KEY ("staff_id") REFERENCES "clinic_staff"("id") ON DELETE CASCADE;
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_staff_branch_branch'
        ) THEN
          ALTER TABLE "staff_branch_associations"
            ADD CONSTRAINT "FK_staff_branch_branch"
            FOREIGN KEY ("branch_id") REFERENCES "clinic_branch"("id") ON DELETE CASCADE;
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_staff_branch_staff_id"
        ON "staff_branch_associations" ("staff_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_staff_branch_branch_id"
        ON "staff_branch_associations" ("branch_id")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "staff_branch_associations"`);
  }
}
