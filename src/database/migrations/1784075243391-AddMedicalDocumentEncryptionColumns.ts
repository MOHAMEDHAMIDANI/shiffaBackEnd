import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMedicalDocumentEncryptionColumns1784075243391
  implements MigrationInterface
{
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "medical_document" ADD COLUMN IF NOT EXISTS "formatVersion" integer NOT NULL DEFAULT 1`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" ADD COLUMN IF NOT EXISTS "storage_path" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" ADD COLUMN IF NOT EXISTS "manifest_iv" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" ADD COLUMN IF NOT EXISTS "manifest_tag" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" ADD COLUMN IF NOT EXISTS "manifest_key_version" text`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" ADD COLUMN IF NOT EXISTS "v1_migrated_at" TIMESTAMP WITH TIME ZONE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "medical_document" DROP COLUMN IF EXISTS "v1_migrated_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" DROP COLUMN IF EXISTS "manifest_key_version"`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" DROP COLUMN IF EXISTS "manifest_tag"`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" DROP COLUMN IF EXISTS "manifest_iv"`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" DROP COLUMN IF EXISTS "storage_path"`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" DROP COLUMN IF EXISTS "formatVersion"`,
    );
  }
}
