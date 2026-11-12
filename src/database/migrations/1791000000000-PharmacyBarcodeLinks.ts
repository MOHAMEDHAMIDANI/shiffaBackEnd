import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Scan-to-link: a pharmacy links an unknown barcode to one of its products.
 * When the product is a national-catalogue medicine, the link is recorded as a
 * "vote"; two different pharmacies agreeing on the same barcode → medicine
 * write the GTIN to medication_catalog for everyone.
 */
export class PharmacyBarcodeLinks1791000000000 implements MigrationInterface {
  name = 'PharmacyBarcodeLinks1791000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS pharmacy_barcode_vote (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        gtin varchar(14) NOT NULL,
        medication_id uuid NOT NULL,
        clinic_id uuid NOT NULL,
        user_id uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_pharmacy_barcode_vote" UNIQUE (gtin, clinic_id)
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pharmacy_barcode_vote_gtin" ON pharmacy_barcode_vote (gtin, medication_id)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS pharmacy_barcode_vote`);
  }
}
