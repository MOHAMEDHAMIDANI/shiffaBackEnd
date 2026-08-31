import { MigrationInterface, QueryRunner } from 'typeorm';

export class UpdateEntitiesForSharing1784427433890
  implements MigrationInterface
{
  name = 'UpdateEntitiesForSharing1784427433890';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Document Permissions
    await queryRunner.query(
      `ALTER TABLE "document_permission" ALTER COLUMN "patientId" DROP NOT NULL`,
    );

    // Medical Document
    await queryRunner.query(
      `ALTER TABLE "medical_document" ADD COLUMN IF NOT EXISTS "public_token" text`,
    );
    await queryRunner.query(`
            DO $$ BEGIN
                ALTER TABLE "medical_document" ADD CONSTRAINT "UQ_public_token" UNIQUE ("public_token");
            EXCEPTION
                WHEN duplicate_object THEN null;
                WHEN duplicate_table THEN null;
                WHEN duplicate_alias THEN null;
            END $$;
        `);
    await queryRunner.query(
      `ALTER TABLE "medical_document" ADD COLUMN IF NOT EXISTS "public_token_created_at" TIMESTAMP WITH TIME ZONE`,
    );

    // Ensure security_level enum exists
    await queryRunner.query(`
            DO $$ BEGIN
                CREATE TYPE "public"."security_level" AS ENUM('PUBLIC', 'PRIVATE', 'CONFIDENTIAL', 'RESTRICTED');
            EXCEPTION
                WHEN duplicate_object THEN null;
            END $$;
        `);

    // Medical Record
    await queryRunner.query(
      `ALTER TABLE "medical_record" ADD COLUMN IF NOT EXISTS "securityLevel" "public"."security_level" DEFAULT 'PRIVATE'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Medical Record
    await queryRunner.query(
      `ALTER TABLE "medical_record" DROP COLUMN "securityLevel"`,
    );

    // Medical Document
    await queryRunner.query(
      `ALTER TABLE "medical_document" DROP COLUMN "public_token_created_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" DROP CONSTRAINT "UQ_public_token"`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" DROP COLUMN "public_token"`,
    );

    // Document Permissions
    await queryRunner.query(
      `ALTER TABLE "document_permission" ALTER COLUMN "patientId" SET NOT NULL`,
    );
  }
}
