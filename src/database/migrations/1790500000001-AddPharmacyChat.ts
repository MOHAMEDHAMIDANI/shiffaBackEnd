import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * XpertPharm plan S4 — step 11: pharmacist ↔ prescriber chat.
 * Adds PHARMACY_DOCTOR / PHARMACY_PATIENT to the conversation type enum and
 * scopes conversations to a prescription.
 */
export class AddPharmacyChat1790500000001 implements MigrationInterface {
  name = 'AddPharmacyChat1790500000001';

  public async up(q: QueryRunner): Promise<void> {
    // The enum type name is found from the column, so it works whatever TypeORM named it.
    const rows: Array<{ typname: string }> = await q.query(`
      SELECT t.typname FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_type t ON t.oid = a.atttypid
      WHERE c.relname = 'conversation' AND a.attname = 'type' AND t.typtype = 'e'
    `);
    for (const { typname } of rows) {
      for (const value of ['PHARMACY_DOCTOR', 'PHARMACY_PATIENT']) {
        await q.query(`ALTER TYPE "${typname}" ADD VALUE IF NOT EXISTS '${value}'`);
      }
    }
    await q.query(`ALTER TABLE "conversation" ADD COLUMN IF NOT EXISTS "prescription_id" uuid`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_conversation_pharmacy_rx" ON "conversation" ("type", "clinic_id", "prescription_id")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    // Postgres cannot drop enum values; only the column and index are removed.
    await q.query(`DROP INDEX IF EXISTS "IDX_conversation_pharmacy_rx"`);
    await q.query(`ALTER TABLE "conversation" DROP COLUMN IF EXISTS "prescription_id"`);
  }
}
