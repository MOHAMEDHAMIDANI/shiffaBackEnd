import { MigrationInterface, QueryRunner } from "typeorm";

export class AddNotificationEntities1774266438995 implements MigrationInterface {
    name = 'AddNotificationEntities1774266438995'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "user" DROP COLUMN IF EXISTS "deviceToken"`);
        await queryRunner.query(`ALTER TABLE "notification_preference" DROP COLUMN IF EXISTS "pushEnabled"`);
        await queryRunner.query(`ALTER TABLE "clinic_branch" ALTER COLUMN "appointmentDuration" SET DEFAULT '30 minutes'`);
        await queryRunner.query(`ALTER TABLE "appointment_day" ALTER COLUMN "slotDuration" SET DEFAULT '30 minutes'`);
        await queryRunner.query(`UPDATE "notification" SET "channel" = 'IN_APP' WHERE "channel"::text = 'PUSH'`);
        await queryRunner.query(`ALTER TYPE "public"."notification_channel_enum" RENAME TO "notification_channel_enum_old"`);
        await queryRunner.query(`CREATE TYPE "public"."notification_channel_enum" AS ENUM('IN_APP', 'EMAIL', 'SMS')`);
        await queryRunner.query(`ALTER TABLE "notification" ALTER COLUMN "channel" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "notification" ALTER COLUMN "channel" TYPE "public"."notification_channel_enum" USING "channel"::"text"::"public"."notification_channel_enum"`);
        await queryRunner.query(`ALTER TABLE "notification" ALTER COLUMN "channel" SET DEFAULT 'IN_APP'`);
        await queryRunner.query(`DROP TYPE "public"."notification_channel_enum_old"`);
        await queryRunner.query(`ALTER TABLE "notification_quiet_hours" ALTER COLUMN "startTime" SET DEFAULT '22:00'`);
        await queryRunner.query(`ALTER TABLE "notification_quiet_hours" ALTER COLUMN "endTime" SET DEFAULT '07:00'`);
        await queryRunner.query(`ALTER TABLE "doctor_availability" ALTER COLUMN "slotDuration" SET DEFAULT '30 minutes'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "doctor_availability" ALTER COLUMN "slotDuration" SET DEFAULT '00:30:00'`);
        await queryRunner.query(`ALTER TABLE "notification_quiet_hours" ALTER COLUMN "endTime" SET DEFAULT '07:00:00'`);
        await queryRunner.query(`ALTER TABLE "notification_quiet_hours" ALTER COLUMN "startTime" SET DEFAULT '22:00:00'`);
        await queryRunner.query(`CREATE TYPE "public"."notification_channel_enum_old" AS ENUM('IN_APP', 'PUSH', 'EMAIL', 'SMS')`);
        await queryRunner.query(`ALTER TABLE "notification" ALTER COLUMN "channel" DROP DEFAULT`);
        await queryRunner.query(`ALTER TABLE "notification" ALTER COLUMN "channel" TYPE "public"."notification_channel_enum_old" USING "channel"::"text"::"public"."notification_channel_enum_old"`);
        await queryRunner.query(`ALTER TABLE "notification" ALTER COLUMN "channel" SET DEFAULT 'IN_APP'`);
        await queryRunner.query(`DROP TYPE "public"."notification_channel_enum"`);
        await queryRunner.query(`ALTER TYPE "public"."notification_channel_enum_old" RENAME TO "notification_channel_enum"`);
        await queryRunner.query(`ALTER TABLE "appointment_day" ALTER COLUMN "slotDuration" SET DEFAULT '00:30:00'`);
        await queryRunner.query(`ALTER TABLE "clinic_branch" ALTER COLUMN "appointmentDuration" SET DEFAULT '00:30:00'`);
        await queryRunner.query(`ALTER TABLE "notification_preference" ADD "pushEnabled" boolean NOT NULL DEFAULT true`);
        await queryRunner.query(`ALTER TABLE "user" ADD "deviceToken" character varying(100)`);
    }

}
