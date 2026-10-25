import { MigrationInterface, QueryRunner } from 'typeorm';

export class CommunityRequestOverhaul1789700000006
  implements MigrationInterface
{
  name = 'CommunityRequestOverhaul1789700000006';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Add photos jsonb column to community_request
    await queryRunner.query(
      `ALTER TABLE "community_request" ADD COLUMN IF NOT EXISTS "photos" jsonb DEFAULT '[]'::jsonb`,
    );

    // 2. Mark active requests with deprecated categories as CANCELLED
    await queryRunner.query(
      `UPDATE "community_request" SET "status" = 'CANCELLED' WHERE "category"::text IN ('ORGAN_PLASMA', 'MEDICAL_TRANSPORT') AND "status" = 'ACTIVE'`,
    );

    // 3. Clean up any existing duplicate responses before creating the unique index
    // Keeps the earliest row (lower ctid) and removes duplicates
    await queryRunner.query(
      `DELETE FROM "community_response" a
       USING "community_response" b
       WHERE a.ctid < b.ctid
         AND a.request_id = b.request_id
         AND a.responder_id = b.responder_id`,
    );

    // 4. Add unique index to prevent duplicate responses from same responder
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_community_response_request_responder" ON "community_response" ("request_id", "responder_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_community_response_request_responder"`,
    );
    await queryRunner.query(
      `ALTER TABLE "community_request" DROP COLUMN IF EXISTS "photos"`,
    );
  }
}
