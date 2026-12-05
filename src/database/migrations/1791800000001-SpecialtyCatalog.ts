import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Specialty catalog (src/specialty/catalog): prescription_template.specialty
 * leaves the Postgres enum (frozen at 31 values) for varchar validated by the
 * catalog, so new specialties need no ALTER TYPE. Legacy aliases are mapped.
 *
 * doctor.specialization is already varchar; its free text is normalized by
 * scripts/normalize-specialties.ts (dry-run first), not here.
 */
export class SpecialtyCatalog1791800000001 implements MigrationInterface {
  name = 'SpecialtyCatalog1791800000001';

  public async up(q: QueryRunner): Promise<void> {
    const rows: Array<{ udt_name: string; data_type: string }> = await q.query(
      `SELECT udt_name, data_type FROM information_schema.columns
        WHERE table_name = 'prescription_template' AND column_name = 'specialty'`,
    );
    if (!rows.length) return;
    if (rows[0].data_type === 'USER-DEFINED') {
      const enumType = rows[0].udt_name;
      await q.query(`ALTER TABLE prescription_template ALTER COLUMN specialty DROP DEFAULT`);
      await q.query(
        `ALTER TABLE prescription_template ALTER COLUMN specialty TYPE varchar(60) USING specialty::text`,
      );
      await q.query(`DROP TYPE IF EXISTS "${enumType}"`);
    }
    await q.query(`ALTER TABLE prescription_template ALTER COLUMN specialty SET DEFAULT 'GENERAL_MEDICINE'`);
    await q.query(`UPDATE prescription_template SET specialty = 'PULMONOLOGY' WHERE specialty = 'PNEUMOLOGY'`);
  }

  public async down(): Promise<void> {
    // Not reverted: the enum could not hold the new catalog keys.
  }
}
