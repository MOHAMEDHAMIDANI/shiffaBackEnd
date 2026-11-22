import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Envelope encryption for medical documents: each file gets its own random
 * data key, stored here encrypted with the master key. A master-key rotation
 * then only re-encrypts this column (32 bytes per file), never the files.
 * Existing documents keep working with their master key until the re-key job
 * moves them over.
 */
export class DocumentDataKeys1791400000008 implements MigrationInterface {
  name = 'DocumentDataKeys1791400000008';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE medical_document ADD COLUMN IF NOT EXISTS data_key text NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE medical_document DROP COLUMN IF EXISTS data_key`);
  }
}
