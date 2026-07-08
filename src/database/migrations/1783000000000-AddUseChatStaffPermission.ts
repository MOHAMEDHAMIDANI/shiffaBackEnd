import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUseChatStaffPermission1783000000000
  implements MigrationInterface
{
  name = 'AddUseChatStaffPermission1783000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_enum e
          JOIN pg_type t ON e.enumtypid = t.oid
          WHERE t.typname = 'clinic_staff_permissions_enum'
            AND e.enumlabel = 'USE_CHAT'
        ) THEN
          ALTER TYPE "clinic_staff_permissions_enum" ADD VALUE IF NOT EXISTS 'USE_CHAT';
        END IF;
      EXCEPTION
        WHEN undefined_object THEN
          ALTER TYPE "staff_permission_enum" ADD VALUE IF NOT EXISTS 'USE_CHAT';
      END $$;
    `);
  }

  public async down(): Promise<void> {
    // PostgreSQL does not support removing enum values safely.
  }
}
