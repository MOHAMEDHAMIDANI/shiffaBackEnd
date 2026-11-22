import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Invoice PDFs are rendered on demand from the current invoice data and no
 * longer stored, so the short-lived `pdf_crypto` column (dev databases only)
 * is removed. No-op where it never existed.
 */
export class DropInvoicePdfCrypto1791400000010 implements MigrationInterface {
  name = 'DropInvoicePdfCrypto1791400000010';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE billing_invoice DROP COLUMN IF EXISTS pdf_crypto`);
  }

  public async down(): Promise<void> {
    /* nothing to restore */
  }
}
