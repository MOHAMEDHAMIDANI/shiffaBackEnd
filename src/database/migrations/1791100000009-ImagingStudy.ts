import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RIS v2 phase 6: patient imaging.
 *  - imaging_study: every study of a patient (gateway, CD/USB/ZIP upload,
 *    clinic device), backfilled from radiology results that have images
 *  - medical_document.public_token_expires_at: share links that expire
 */
export class ImagingStudy1791100000009 implements MigrationInterface {
  name = 'ImagingStudy1791100000009';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "imaging_study" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "patient_id" uuid,
        "clinic_id" uuid NOT NULL,
        "branch_id" uuid,
        "order_id" uuid,
        "source" varchar(20) NOT NULL DEFAULT 'SCANNER',
        "document_id" uuid,
        "study_instance_uid" varchar(128),
        "modality" varchar(32),
        "body_part" varchar(128),
        "description" varchar(255),
        "study_date" TIMESTAMP WITH TIME ZONE,
        "series_count" int,
        "image_count" int,
        "created_by" uuid,
        "shared_with_patient" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_imaging_study" PRIMARY KEY ("id"),
        CONSTRAINT "FK_imaging_study_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_imaging_study_patient" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_imaging_study_order" FOREIGN KEY ("order_id") REFERENCES "ancillary_order"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_imaging_study_document" FOREIGN KEY ("document_id") REFERENCES "medical_document"("id") ON DELETE SET NULL
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_imaging_study_patient" ON "imaging_study" ("patient_id")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_imaging_study_clinic" ON "imaging_study" ("clinic_id")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_imaging_study_order" ON "imaging_study" ("order_id") WHERE "order_id" IS NOT NULL`);
    // One row per study and facility (gateway retries, re-attach).
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_imaging_study_uid" ON "imaging_study" ("clinic_id", "study_instance_uid")
      WHERE "study_instance_uid" IS NOT NULL`);

    // Backfill: radiology results that already have images.
    await q.query(`
      INSERT INTO "imaging_study" ("patient_id", "clinic_id", "branch_id", "order_id", "source", "document_id",
                                   "study_instance_uid", "modality", "body_part", "study_date", "series_count", "image_count")
      SELECT o.patient_id, COALESCE(o.destination_clinic_id, o.clinic_id), o.branch_id, o.id, 'SCANNER', r.result_document_id,
             r.dicom_study_instance_uid, d.modality::text, d.body_region, COALESCE(r.study_date, r.created_at),
             r.dicom_series_count, r.dicom_image_count
      FROM radiology_result r
      JOIN ancillary_order o ON o.id = r.order_id
      LEFT JOIN radiology_order_detail d ON d.order_id = o.id
      WHERE r.parent_result_id IS NULL
        AND (r.result_document_id IS NOT NULL OR r.dicom_study_instance_uid IS NOT NULL)
        AND EXISTS (SELECT 1 FROM clinic c WHERE c.id = COALESCE(o.destination_clinic_id, o.clinic_id))
      ON CONFLICT DO NOTHING`);

    await q.query(`ALTER TABLE "medical_document" ADD COLUMN IF NOT EXISTS "public_token_expires_at" TIMESTAMP WITH TIME ZONE`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "medical_document" DROP COLUMN IF EXISTS "public_token_expires_at"`);
    await q.query(`DROP TABLE IF EXISTS "imaging_study"`);
  }
}
