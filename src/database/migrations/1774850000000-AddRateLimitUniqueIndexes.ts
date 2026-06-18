import { MigrationInterface, QueryRunner } from "typeorm";

export class AddRateLimitUniqueIndexes1774850000000 implements MigrationInterface {
    name = 'AddRateLimitUniqueIndexes1774850000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        // Clean up existing duplicates for user_id before applying the unique index
        await queryRunner.query(`
            UPDATE "queue_ticket"
            SET "status" = 'CANCELLED'
            WHERE "id" IN (
                SELECT "id" FROM (
                    SELECT "id",
                           ROW_NUMBER() OVER (PARTITION BY "user_id", "queue_session_id" ORDER BY "createdAt" DESC) as rn
                    FROM "queue_ticket"
                    WHERE "user_id" IS NOT NULL AND "status" NOT IN ('CANCELLED', 'NO_SHOW')
                ) t
                WHERE t.rn > 1
            )
        `);

        // Clean up existing duplicates for patient_id before applying the unique index
        await queryRunner.query(`
            UPDATE "queue_ticket"
            SET "status" = 'CANCELLED'
            WHERE "id" IN (
                SELECT "id" FROM (
                    SELECT "id",
                           ROW_NUMBER() OVER (PARTITION BY "patient_id", "queue_session_id" ORDER BY "createdAt" DESC) as rn
                    FROM "queue_ticket"
                    WHERE "patient_id" IS NOT NULL AND "status" NOT IN ('CANCELLED', 'NO_SHOW')
                ) t
                WHERE t.rn > 1
            )
        `);

        await queryRunner.query(`CREATE UNIQUE INDEX "uq_active_ticket_per_user_session" ON "queue_ticket" ("user_id", "queue_session_id") WHERE "user_id" IS NOT NULL AND "status" NOT IN ('CANCELLED', 'NO_SHOW')`);
        await queryRunner.query(`CREATE UNIQUE INDEX "uq_active_ticket_per_patient_session" ON "queue_ticket" ("patient_id", "queue_session_id") WHERE "patient_id" IS NOT NULL AND "status" NOT IN ('CANCELLED', 'NO_SHOW')`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "public"."uq_active_ticket_per_patient_session"`);
        await queryRunner.query(`DROP INDEX "public"."uq_active_ticket_per_user_session"`);
    }
}
