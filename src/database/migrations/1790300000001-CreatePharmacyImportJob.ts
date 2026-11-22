import { MigrationInterface, QueryRunner } from 'typeorm';

/** XpertPharm plan step 17 — file import jobs (upload → mapping → dry run → commit). */
export class CreatePharmacyImportJob1790300000001 implements MigrationInterface {
  name = 'CreatePharmacyImportJob1790300000001';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pharmacy_import_job" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "type" character varying(20) NOT NULL,
        "file_name" character varying(255) NOT NULL,
        "status" character varying(15) NOT NULL DEFAULT 'UPLOADED',
        "headers" jsonb NOT NULL DEFAULT '[]',
        "rows" jsonb NOT NULL DEFAULT '[]',
        "total_rows" integer NOT NULL DEFAULT 0,
        "mapping" jsonb NOT NULL DEFAULT '{}',
        "options" jsonb NOT NULL DEFAULT '{}',
        "result" jsonb,
        "created_by_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "finished_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_pharmacy_import_job" PRIMARY KEY ("id"),
        CONSTRAINT "FK_pharmacy_import_job_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic" ("id") ON DELETE CASCADE
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_import_job_clinic" ON "pharmacy_import_job" ("clinic_id", "created_at")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "pharmacy_import_job"`);
  }
}
