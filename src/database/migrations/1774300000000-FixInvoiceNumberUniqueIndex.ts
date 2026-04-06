import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixInvoiceNumberUniqueIndex1774300000000 implements MigrationInterface {
  name = 'FixInvoiceNumberUniqueIndex1774300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop the old global unique index (may have either name depending on TypeORM version)
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_6480dde3401ed47f3b62bcf5d9"`).catch(() => {});
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_6480dde3401ed47f3b62bcf5d9"`).catch(() => {});

    // Also drop any other unique index on invoice_number that may exist
    await queryRunner.query(`
      DO $$
      DECLARE
        idx_name TEXT;
      BEGIN
        FOR idx_name IN
          SELECT i.relname
          FROM pg_index ix
          JOIN pg_class t ON t.oid = ix.indrelid
          JOIN pg_class i ON i.oid = ix.indexrelid
          JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(ix.indkey)
          WHERE t.relname = 'billing_invoice'
            AND a.attname = 'invoice_number'
            AND ix.indisunique = true
        LOOP
          EXECUTE 'DROP INDEX IF EXISTS "' || idx_name || '"';
        END LOOP;
      END;
      $$;
    `);

    // Create the correct partial unique index scoped to clinic
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_billing_invoice_clinic_number"
      ON "billing_invoice" ("clinic_id", "invoice_number")
      WHERE "invoice_number" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_billing_invoice_clinic_number"`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "IDX_6480dde3401ed47f3b62bcf5d9"
      ON "billing_invoice" ("invoice_number")
    `);
  }
}
