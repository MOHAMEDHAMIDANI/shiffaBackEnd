import { MigrationInterface, QueryRunner } from "typeorm";

export class AddConversationCascades1785356391260 implements MigrationInterface {
    name = 'AddConversationCascades1785356391260'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "lab_result" DROP CONSTRAINT "FK_08619a427d9cc70a0721e747906"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP CONSTRAINT "FK_0577e4fc7a15627d4daab1c849d"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP CONSTRAINT "FK_bbb4958ecc27419131004a5c875"`);
        await queryRunner.query(`ALTER TABLE "conversation" DROP CONSTRAINT "FK_a2998c320d59f70a56aabc75a43"`);
        await queryRunner.query(`ALTER TABLE "conversation" DROP CONSTRAINT "FK_b403cdc179297af5fb624f76ad7"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_08619a427d9cc70a0721e74790"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_0577e4fc7a15627d4daab1c849"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "lab_request_id"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "hasCriticalValues"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "createdAt"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "updatedAt"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "pdfUrl"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP CONSTRAINT "UQ_0577e4fc7a15627d4daab1c849d"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "order_id"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "has_critical_values"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "created_at"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "updated_at"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "pdf_url"`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "order_id" uuid NOT NULL`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD CONSTRAINT "UQ_0577e4fc7a15627d4daab1c849d" UNIQUE ("order_id")`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "pdf_url" text`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "has_critical_values" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "lab_request_id" uuid NOT NULL`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "pdfUrl" text`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "hasCriticalValues" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`);
        await queryRunner.query(`ALTER TYPE "public"."subscription_plan_tier_enum" RENAME TO "subscription_plan_tier_enum_old"`);
        await queryRunner.query(`CREATE TYPE "public"."subscription_plan_tier_enum" AS ENUM('FREE', 'SOLO', 'CLINIC', 'PHARMACY', 'LABORATORY', 'RADIOLOGY', 'PREMIUM', 'ENTERPRISE')`);
        await queryRunner.query(`ALTER TABLE "subscription_plan" ALTER COLUMN "tier" TYPE "public"."subscription_plan_tier_enum" USING "tier"::"text"::"public"."subscription_plan_tier_enum"`);
        await queryRunner.query(`DROP TYPE "public"."subscription_plan_tier_enum_old"`);
        await queryRunner.query(`ALTER TABLE "clinic_branch" ALTER COLUMN "appointmentDuration" SET DEFAULT '30 minutes'`);
        await queryRunner.query(`ALTER TABLE "doctor_availability" ALTER COLUMN "slotDuration" SET DEFAULT '30 minutes'`);
        await queryRunner.query(`ALTER TABLE "appointment_day" ALTER COLUMN "slotDuration" SET DEFAULT '30 minutes'`);
        await queryRunner.query(`ALTER TABLE "notification_quiet_hours" ALTER COLUMN "startTime" SET DEFAULT '22:00'`);
        await queryRunner.query(`ALTER TABLE "notification_quiet_hours" ALTER COLUMN "endTime" SET DEFAULT '07:00'`);
        await queryRunner.query(`CREATE INDEX "IDX_0577e4fc7a15627d4daab1c849" ON "lab_result" ("order_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_08619a427d9cc70a0721e74790" ON "lab_result" ("lab_request_id") `);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD CONSTRAINT "FK_0577e4fc7a15627d4daab1c849d" FOREIGN KEY ("order_id") REFERENCES "ancillary_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD CONSTRAINT "FK_bbb4958ecc27419131004a5c875" FOREIGN KEY ("performed_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD CONSTRAINT "FK_08619a427d9cc70a0721e747906" FOREIGN KEY ("lab_request_id") REFERENCES "lab_request"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "conversation" ADD CONSTRAINT "FK_a2998c320d59f70a56aabc75a43" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "conversation" ADD CONSTRAINT "FK_b403cdc179297af5fb624f76ad7" FOREIGN KEY ("branch_id") REFERENCES "clinic_branch"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "conversation" DROP CONSTRAINT "FK_b403cdc179297af5fb624f76ad7"`);
        await queryRunner.query(`ALTER TABLE "conversation" DROP CONSTRAINT "FK_a2998c320d59f70a56aabc75a43"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP CONSTRAINT "FK_08619a427d9cc70a0721e747906"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP CONSTRAINT "FK_bbb4958ecc27419131004a5c875"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP CONSTRAINT "FK_0577e4fc7a15627d4daab1c849d"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_08619a427d9cc70a0721e74790"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_0577e4fc7a15627d4daab1c849"`);
        await queryRunner.query(`ALTER TABLE "notification_quiet_hours" ALTER COLUMN "endTime" SET DEFAULT '07:00:00'`);
        await queryRunner.query(`ALTER TABLE "notification_quiet_hours" ALTER COLUMN "startTime" SET DEFAULT '22:00:00'`);
        await queryRunner.query(`ALTER TABLE "appointment_day" ALTER COLUMN "slotDuration" SET DEFAULT '00:30:00'`);
        await queryRunner.query(`ALTER TABLE "doctor_availability" ALTER COLUMN "slotDuration" SET DEFAULT '00:30:00'`);
        await queryRunner.query(`ALTER TABLE "clinic_branch" ALTER COLUMN "appointmentDuration" SET DEFAULT '00:30:00'`);
        await queryRunner.query(`CREATE TYPE "public"."subscription_plan_tier_enum_old" AS ENUM('CLINIC', 'ENTERPRISE', 'FREE', 'PREMIUM', 'SOLO')`);
        await queryRunner.query(`ALTER TABLE "subscription_plan" ALTER COLUMN "tier" TYPE "public"."subscription_plan_tier_enum_old" USING "tier"::"text"::"public"."subscription_plan_tier_enum_old"`);
        await queryRunner.query(`DROP TYPE "public"."subscription_plan_tier_enum"`);
        await queryRunner.query(`ALTER TYPE "public"."subscription_plan_tier_enum_old" RENAME TO "subscription_plan_tier_enum"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "updatedAt"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "createdAt"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "hasCriticalValues"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "pdfUrl"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "lab_request_id"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "updated_at"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "created_at"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "has_critical_values"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "pdf_url"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP CONSTRAINT "UQ_0577e4fc7a15627d4daab1c849d"`);
        await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "order_id"`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "pdf_url" text`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "has_critical_values" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "order_id" uuid NOT NULL`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD CONSTRAINT "UQ_0577e4fc7a15627d4daab1c849d" UNIQUE ("order_id")`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "pdfUrl" text`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "hasCriticalValues" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD "lab_request_id" uuid NOT NULL`);
        await queryRunner.query(`CREATE INDEX "IDX_0577e4fc7a15627d4daab1c849" ON "lab_result" ("order_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_08619a427d9cc70a0721e74790" ON "lab_result" ("lab_request_id") `);
        await queryRunner.query(`ALTER TABLE "conversation" ADD CONSTRAINT "FK_b403cdc179297af5fb624f76ad7" FOREIGN KEY ("branch_id") REFERENCES "clinic_branch"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "conversation" ADD CONSTRAINT "FK_a2998c320d59f70a56aabc75a43" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD CONSTRAINT "FK_bbb4958ecc27419131004a5c875" FOREIGN KEY ("performed_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD CONSTRAINT "FK_0577e4fc7a15627d4daab1c849d" FOREIGN KEY ("order_id") REFERENCES "ancillary_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "lab_result" ADD CONSTRAINT "FK_08619a427d9cc70a0721e747906" FOREIGN KEY ("lab_request_id") REFERENCES "lab_request"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

}
