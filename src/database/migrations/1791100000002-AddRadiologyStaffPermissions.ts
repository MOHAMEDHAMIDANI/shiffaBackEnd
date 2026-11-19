import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RIS v2 phase 2: radiology staff permissions. Added to every Postgres enum
 * type backing `staff_permission` (clinic_staff and clinic_role columns each
 * have their own type), found via an existing value.
 *
 * Runs in the global transaction (migrationsTransactionMode "all"). A new enum
 * value cannot be used in the transaction that adds it, so there is no
 * backfill: the legacy UPLOAD_IMAGING_RESULTS already counts as "perform
 * imaging" in PatientAccessService.
 */
export class AddRadiologyStaffPermissions1791100000002 implements MigrationInterface {
  name = 'AddRadiologyStaffPermissions1791100000002';

  private readonly values = ['PERFORM_IMAGING', 'REPORT_IMAGING', 'MANAGE_DICOM_AGENT'];

  public async up(q: QueryRunner): Promise<void> {
    const types: Array<{ typname: string }> = await q.query(`
      SELECT DISTINCT t.typname FROM pg_type t
      JOIN pg_enum e ON e.enumtypid = t.oid
      WHERE e.enumlabel = 'UPLOAD_IMAGING_RESULTS'
    `);
    for (const { typname } of types) {
      for (const value of this.values) {
        await q.query(`ALTER TYPE "${typname}" ADD VALUE IF NOT EXISTS '${value}'`);
      }
    }
  }

  public async down(): Promise<void> {
    // Postgres cannot drop enum values safely.
  }
}
