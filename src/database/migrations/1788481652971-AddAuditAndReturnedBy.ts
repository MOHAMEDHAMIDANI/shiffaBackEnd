import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuditAndReturnedBy1788481652971 implements MigrationInterface {
  name = 'AddAuditAndReturnedBy1788481652971';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create enum types only if they don't exist
    await queryRunner.query(`DO $$ BEGIN
            CREATE TYPE "public"."clinic_stock_audit_itemtype_enum" AS ENUM('SUPPLY', 'MEDICATION');
        EXCEPTION WHEN duplicate_object THEN NULL; END $$`);

    await queryRunner.query(`DO $$ BEGIN
            CREATE TYPE "public"."clinic_stock_audit_action_enum" AS ENUM('EDIT', 'DELETE');
        EXCEPTION WHEN duplicate_object THEN NULL; END $$`);

    // Create audit table if not exists
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS "clinic_stock_audit" (
            "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
            "clinic_id" uuid NOT NULL,
            "branch_id" uuid,
            "itemType" "public"."clinic_stock_audit_itemtype_enum" NOT NULL DEFAULT 'SUPPLY',
            "item_id" character varying NOT NULL,
            "itemName" character varying(255) NOT NULL,
            "action" "public"."clinic_stock_audit_action_enum" NOT NULL,
            "user_id" uuid NOT NULL,
            "changes" jsonb,
            "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            CONSTRAINT "PK_c4c9b765b65b904b67c4dafbacc" PRIMARY KEY ("id")
        )`);

    // Create indexes only if they don't exist
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_ee70ebfc9137558a6d634f1339" ON "clinic_stock_audit" ("clinic_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_2600ab9e1265bf3230680d9af0" ON "clinic_stock_audit" ("branch_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_0cd005e1cbe5358052adb96766" ON "clinic_stock_audit" ("item_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_4fba33a76449990eea52b9d7e7" ON "clinic_stock_audit" ("user_id")`,
    );

    // Add columns if not exists
    await queryRunner.query(
      `ALTER TABLE "clinic_stock_movement" ADD COLUMN IF NOT EXISTS "returned_by_user_id" uuid`,
    );

    await queryRunner.query(
      `ALTER TABLE "clinic_branch" ALTER COLUMN "appointmentDuration" SET DEFAULT '30 minutes'`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_availability" ALTER COLUMN "slotDuration" SET DEFAULT '30 minutes'`,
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

    // Create indexes if not exists
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_a4e1b2d281d1f691cbbb804df1" ON "clinic_stock_movement" ("returned_by_user_id")`,
    );

    // Add foreign keys only if they don't exist
    await queryRunner.query(`DO $$ BEGIN
            ALTER TABLE "clinic_stock_movement" ADD CONSTRAINT "FK_a4e1b2d281d1f691cbbb804df1c" FOREIGN KEY ("returned_by_user_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
        EXCEPTION WHEN duplicate_object THEN NULL; END $$`);

    await queryRunner.query(`DO $$ BEGIN
            ALTER TABLE "clinic_stock_audit" ADD CONSTRAINT "FK_ee70ebfc9137558a6d634f13398" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
        EXCEPTION WHEN duplicate_object THEN NULL; END $$`);

    await queryRunner.query(`DO $$ BEGIN
            ALTER TABLE "clinic_stock_audit" ADD CONSTRAINT "FK_2600ab9e1265bf3230680d9af0f" FOREIGN KEY ("branch_id") REFERENCES "clinic_branch"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
        EXCEPTION WHEN duplicate_object THEN NULL; END $$`);

    await queryRunner.query(`DO $$ BEGIN
            ALTER TABLE "clinic_stock_audit" ADD CONSTRAINT "FK_4fba33a76449990eea52b9d7e70" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
        EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "clinic_stock_audit" DROP CONSTRAINT IF EXISTS "FK_4fba33a76449990eea52b9d7e70"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_stock_audit" DROP CONSTRAINT IF EXISTS "FK_2600ab9e1265bf3230680d9af0f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_stock_audit" DROP CONSTRAINT IF EXISTS "FK_ee70ebfc9137558a6d634f13398"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_stock_movement" DROP CONSTRAINT IF EXISTS "FK_a4e1b2d281d1f691cbbb804df1c"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_a4e1b2d281d1f691cbbb804df1"`,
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
      `ALTER TABLE "doctor_availability" ALTER COLUMN "slotDuration" SET DEFAULT '00:30:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_branch" ALTER COLUMN "appointmentDuration" SET DEFAULT '00:30:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_stock_movement" DROP COLUMN IF EXISTS "returned_by_user_id"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_4fba33a76449990eea52b9d7e7"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_0cd005e1cbe5358052adb96766"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_2600ab9e1265bf3230680d9af0"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_ee70ebfc9137558a6d634f1339"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "clinic_stock_audit"`);
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."clinic_stock_audit_action_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."clinic_stock_audit_itemtype_enum"`,
    );
  }
}
