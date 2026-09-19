import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSubscriptionToClinicApplication1789500000000
  implements MigrationInterface
{
  name = 'AddSubscriptionToClinicApplication1789500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "clinic_applications"
        ADD COLUMN IF NOT EXISTS "subscriptionDuration" varchar(50),
        ADD COLUMN IF NOT EXISTS "doctorsCount" int DEFAULT 1,
        ADD COLUMN IF NOT EXISTS "branchesCount" int DEFAULT 1,
        ADD COLUMN IF NOT EXISTS "selectedAddons" text[] DEFAULT '{}',
        ADD COLUMN IF NOT EXISTS "monthlyPrice" numeric(12, 2),
        ADD COLUMN IF NOT EXISTS "totalPrice" numeric(12, 2);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "clinic_applications"
        DROP COLUMN IF EXISTS "totalPrice",
        DROP COLUMN IF EXISTS "monthlyPrice",
        DROP COLUMN IF EXISTS "selectedAddons",
        DROP COLUMN IF EXISTS "branchesCount",
        DROP COLUMN IF EXISTS "doctorsCount",
        DROP COLUMN IF EXISTS "subscriptionDuration";
    `);
  }
}
