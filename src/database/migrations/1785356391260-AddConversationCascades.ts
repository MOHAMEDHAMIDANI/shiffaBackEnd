import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddConversationCascades1785356391260
  implements MigrationInterface
{
  name = 'AddConversationCascades1785356391260';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_08619a427d9cc70a0721e747906"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_0577e4fc7a15627d4daab1c849d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_bbb4958ecc27419131004a5c875"`,
    );
    await queryRunner.query(
      `ALTER TABLE "conversation" DROP CONSTRAINT IF EXISTS "FK_a2998c320d59f70a56aabc75a43"`,
    );
    await queryRunner.query(
      `ALTER TABLE "conversation" DROP CONSTRAINT IF EXISTS "FK_b403cdc179297af5fb624f76ad7"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_08619a427d9cc70a0721e74790"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_0577e4fc7a15627d4daab1c849"`,
    );

    await queryRunner.query(`
            DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'subscription_plan_tier_enum')
                   AND NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'subscription_plan_tier_enum_old') THEN
                    ALTER TYPE "public"."subscription_plan_tier_enum" RENAME TO "subscription_plan_tier_enum_old";
                END IF;
            END $$;
        `);
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'subscription_plan_tier_enum') THEN
                    CREATE TYPE "public"."subscription_plan_tier_enum" AS ENUM('FREE', 'SOLO', 'CLINIC', 'PHARMACY', 'LABORATORY', 'RADIOLOGY', 'PREMIUM', 'ENTERPRISE');
                END IF;
            END $$;
        `);
    await queryRunner.query(
      `ALTER TABLE "subscription_plan" ALTER COLUMN "tier" TYPE "public"."subscription_plan_tier_enum" USING "tier"::"text"::"public"."subscription_plan_tier_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."subscription_plan_tier_enum_old"`,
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
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_0577e4fc7a15627d4daab1c849" ON "lab_result" ("order_id") `,
    );
    // NOTE: lab_request_id index removed — column was dropped in AddAncillaryOrders migration
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_0577e4fc7a15627d4daab1c849d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" ADD CONSTRAINT "FK_0577e4fc7a15627d4daab1c849d" FOREIGN KEY ("order_id") REFERENCES "ancillary_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_bbb4958ecc27419131004a5c875"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" ADD CONSTRAINT "FK_bbb4958ecc27419131004a5c875" FOREIGN KEY ("performed_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    // NOTE: lab_result→lab_request FK removed — lab_request table no longer exists (laboratory module deleted)
    await queryRunner.query(
      `ALTER TABLE "conversation" DROP CONSTRAINT IF EXISTS "FK_a2998c320d59f70a56aabc75a43"`,
    );
    await queryRunner.query(
      `ALTER TABLE "conversation" ADD CONSTRAINT "FK_a2998c320d59f70a56aabc75a43" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "conversation" DROP CONSTRAINT IF EXISTS "FK_b403cdc179297af5fb624f76ad7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "conversation" ADD CONSTRAINT "FK_b403cdc179297af5fb624f76ad7" FOREIGN KEY ("branch_id") REFERENCES "clinic_branch"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "conversation" DROP CONSTRAINT IF EXISTS "FK_b403cdc179297af5fb624f76ad7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "conversation" DROP CONSTRAINT IF EXISTS "FK_a2998c320d59f70a56aabc75a43"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_08619a427d9cc70a0721e747906"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_bbb4958ecc27419131004a5c875"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_0577e4fc7a15627d4daab1c849d"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_08619a427d9cc70a0721e74790"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_0577e4fc7a15627d4daab1c849"`,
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
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'subscription_plan_tier_enum_old') THEN
                    CREATE TYPE "public"."subscription_plan_tier_enum_old" AS ENUM('CLINIC', 'ENTERPRISE', 'FREE', 'PREMIUM', 'SOLO');
                END IF;
            END $$;
        `);
    await queryRunner.query(
      `ALTER TABLE "subscription_plan" ALTER COLUMN "tier" TYPE "public"."subscription_plan_tier_enum_old" USING "tier"::"text"::"public"."subscription_plan_tier_enum_old"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."subscription_plan_tier_enum"`,
    );
    await queryRunner.query(`
            DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'subscription_plan_tier_enum_old') THEN
                    ALTER TYPE "public"."subscription_plan_tier_enum_old" RENAME TO "subscription_plan_tier_enum";
                END IF;
            END $$;
        `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_0577e4fc7a15627d4daab1c849" ON "lab_result" ("order_id") `,
    );
    // NOTE: lab_request_id index removed — column was dropped in earlier migration
    await queryRunner.query(
      `ALTER TABLE "conversation" DROP CONSTRAINT IF EXISTS "FK_b403cdc179297af5fb624f76ad7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "conversation" ADD CONSTRAINT "FK_b403cdc179297af5fb624f76ad7" FOREIGN KEY ("branch_id") REFERENCES "clinic_branch"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "conversation" DROP CONSTRAINT IF EXISTS "FK_a2998c320d59f70a56aabc75a43"`,
    );
    await queryRunner.query(
      `ALTER TABLE "conversation" ADD CONSTRAINT "FK_a2998c320d59f70a56aabc75a43" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_bbb4958ecc27419131004a5c875"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" ADD CONSTRAINT "FK_bbb4958ecc27419131004a5c875" FOREIGN KEY ("performed_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_0577e4fc7a15627d4daab1c849d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" ADD CONSTRAINT "FK_0577e4fc7a15627d4daab1c849d" FOREIGN KEY ("order_id") REFERENCES "ancillary_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    // NOTE: lab_result→lab_request FK removed — lab_request table no longer exists
  }
}
