import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Support conversations between a facility and the Shiffa team. One per
 * facility, enforced in AdminSupportService (advisory lock), because the new
 * enum value cannot be used in an index within the transaction that adds it.
 */
export class SupportConversation1791400000006 implements MigrationInterface {
  name = 'SupportConversation1791400000006';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TYPE "public"."conversation_type_enum" ADD VALUE IF NOT EXISTS 'SUPPORT'`,
    );
  }

  public async down(): Promise<void> {
    // Enum values cannot be dropped in PostgreSQL.
  }
}
