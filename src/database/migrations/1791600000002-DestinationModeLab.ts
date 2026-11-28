import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Lab orders sent to a partner Shiffa laboratory (were mis-tagged
 * SHIFFA_RADIOLOGY). Runs in the global transaction (migrationsTransactionMode
 * "all"): the new value is only added here, never used in the same
 * transaction; old orders are re-labelled at runtime by LabCatalogService.
 */
export class DestinationModeLab1791600000002 implements MigrationInterface {
  name = 'DestinationModeLab1791600000002';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TYPE "public"."ancillary_order_destination_mode_enum" ADD VALUE IF NOT EXISTS 'SHIFFA_LAB'`,
    );
  }

  public async down(): Promise<void> {
    // Postgres cannot drop an enum value; keeping it is harmless.
  }
}
