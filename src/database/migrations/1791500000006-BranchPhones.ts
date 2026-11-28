import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Several phone numbers per branch: [{ number, label, isPrimary, whatsapp }].
 * "phoneNumber" stays and always holds the main number (PDFs, search, SMS).
 */
export class BranchPhones1791500000006 implements MigrationInterface {
  name = 'BranchPhones1791500000006';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE clinic_branch ADD COLUMN IF NOT EXISTS phones jsonb NULL`);
    await q.query(`
      UPDATE clinic_branch
         SET phones = jsonb_build_array(jsonb_build_object(
               'number', "phoneNumber", 'label', 'ACCUEIL', 'isPrimary', true, 'whatsapp', false))
       WHERE phones IS NULL AND "phoneNumber" IS NOT NULL AND "phoneNumber" <> ''`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE clinic_branch DROP COLUMN IF EXISTS phones`);
  }
}
