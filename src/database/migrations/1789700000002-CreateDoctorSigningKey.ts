import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates the `doctor_signing_key` table used to store per-doctor Ed25519
 * key pairs for prescription cryptographic signing.
 *
 * Security notes:
 *   - `privateKey` is stored encrypted at rest via the app-level encryption
 *     transformer (AES-256-GCM). The raw column is TEXT to hold the ciphertext.
 *   - A FK to the `doctor` table enforces referential integrity: deleting a
 *     doctor cascade-deletes their signing key, preventing orphaned keys.
 *   - The primary key IS the doctorId (one key pair per doctor).
 *   - `updatedAt` is maintained manually (or via triggers); used to detect
 *     key rotation events.
 *
 * Migration is idempotent: CREATE TABLE IF NOT EXISTS / DROP TABLE IF EXISTS.
 */
export class CreateDoctorSigningKey1789700000002 implements MigrationInterface {
  name = 'CreateDoctorSigningKey1789700000002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "doctor_signing_key" (
        "doctorId"  uuid        NOT NULL,
        "publicKey" text        NOT NULL,
        "privateKey" text       NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_doctor_signing_key" PRIMARY KEY ("doctorId"),
        CONSTRAINT "FK_doctor_signing_key_doctor"
          FOREIGN KEY ("doctorId")
          REFERENCES "doctor" ("id")
          ON DELETE CASCADE
      );
    `);

    // Index to make lookups by doctorId fast (the PK covers this,
    // but an explicit named index makes the query plan obvious in EXPLAIN).
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_doctor_signing_key_doctorId"
        ON "doctor_signing_key" ("doctorId");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_doctor_signing_key_doctorId";
    `);
    await queryRunner.query(`
      DROP TABLE IF EXISTS "doctor_signing_key";
    `);
  }
}
