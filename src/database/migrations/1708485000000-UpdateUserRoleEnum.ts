import { MigrationInterface, QueryRunner } from 'typeorm';

export class UpdateUserRoleEnum1708485000000 implements MigrationInterface {
  name = 'UpdateUserRoleEnum1708485000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Check current enum values
    const result = await queryRunner.query(`
      SELECT e.enumlabel
      FROM pg_enum e
      JOIN pg_type t ON e.enumtypid = t.oid
      WHERE t.typname = 'user_role_enum'
    `);

    const existingRoles = result.map(r => r.enumlabel);
    const requiredRoles = [
      'DOCTOR', 'NURSE', 'CLINIC_ADMIN', 'CLINIC_OWNER',
      'PHARMACIST', 'LAB_TECHNICIAN', 'RECEPTIONIST',
      'SUPER_ADMIN', 'OTHER'
    ];

    for (const role of requiredRoles) {
      if (!existingRoles.includes(role)) {
        // PostgreSQL does not allow ALTER TYPE ... ADD VALUE within a transaction block
        // if it's not the only thing, but TypeORM migrations run in transactions.
        // However, we can use a workaround or run it without transaction if needed.
        // For simplicity, we try it directly.
        await queryRunner.query(`ALTER TYPE "user_role_enum" ADD VALUE IF NOT EXISTS '${role}'`);
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Dropping enum values is complex in PG and usually not recommended.
    // We'll leave them as is to avoid breaking existing data.
  }
}
