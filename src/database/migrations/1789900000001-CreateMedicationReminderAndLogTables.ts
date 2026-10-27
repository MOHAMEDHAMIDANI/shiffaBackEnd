import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMedicationReminderAndLogTables1789900000001 implements MigrationInterface {
  name = 'CreateMedicationReminderAndLogTables1789900000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`);

    // 1. Create medication_frequency_enum
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'medication_frequency_enum') THEN
          CREATE TYPE "public"."medication_frequency_enum" AS ENUM(
            'ONCE_DAILY',
            'TWICE_DAILY',
            'THREE_TIMES_DAILY',
            'FOUR_TIMES_DAILY',
            'AS_NEEDED',
            'CUSTOM'
          );
        END IF;
      END $$;
    `);

    // 2. Create medication_source_enum
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'medication_source_enum') THEN
          CREATE TYPE "public"."medication_source_enum" AS ENUM(
            'SELF',
            'PRESCRIPTION'
          );
        END IF;
      END $$;
    `);

    // 3. Create dose_status_enum
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'dose_status_enum') THEN
          CREATE TYPE "public"."dose_status_enum" AS ENUM(
            'PENDING',
            'TAKEN',
            'SKIPPED',
            'MISSED'
          );
        END IF;
      END $$;
    `);

    // 4. Create medication_reminder table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "medication_reminder" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "medicationName" character varying(250) NOT NULL,
        "dosage" character varying(50) NOT NULL,
        "unit" character varying(50) NOT NULL DEFAULT 'comprimé',
        "frequency" "public"."medication_frequency_enum" NOT NULL DEFAULT 'ONCE_DAILY',
        "scheduleTimes" text NOT NULL,
        "daysOfWeek" text,
        "startDate" date NOT NULL,
        "endDate" date,
        "instructions" character varying(255),
        "color" character varying(50) NOT NULL DEFAULT 'blue',
        "isActive" boolean NOT NULL DEFAULT true,
        "source" "public"."medication_source_enum" NOT NULL DEFAULT 'SELF',
        "notes" text,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_medication_reminder" PRIMARY KEY ("id"),
        CONSTRAINT "FK_medication_reminder_user"
          FOREIGN KEY ("userId")
          REFERENCES "user" ("id")
          ON DELETE CASCADE
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_medication_reminder_userId"
        ON "medication_reminder" ("userId");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_medication_reminder_isActive"
        ON "medication_reminder" ("isActive");
    `);

    // 5. Create medication_log table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "medication_log" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "reminderId" uuid NOT NULL,
        "userId" uuid NOT NULL,
        "scheduledFor" TIMESTAMP WITH TIME ZONE NOT NULL,
        "status" "public"."dose_status_enum" NOT NULL DEFAULT 'PENDING',
        "takenAt" TIMESTAMP WITH TIME ZONE,
        "notes" character varying(255),
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_medication_log" PRIMARY KEY ("id"),
        CONSTRAINT "FK_medication_log_reminder"
          FOREIGN KEY ("reminderId")
          REFERENCES "medication_reminder" ("id")
          ON DELETE CASCADE
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_medication_log_reminderId"
        ON "medication_log" ("reminderId");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_medication_log_userId"
        ON "medication_log" ("userId");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_medication_log_userId_scheduledFor"
        ON "medication_log" ("userId", "scheduledFor");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_medication_log_userId_scheduledFor";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_medication_log_userId";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_medication_log_reminderId";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "medication_log";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_medication_reminder_isActive";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_medication_reminder_userId";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "medication_reminder";`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."dose_status_enum";`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."medication_source_enum";`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."medication_frequency_enum";`);
  }
}
