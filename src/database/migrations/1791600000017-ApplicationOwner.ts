import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Join-us applications carry the owner's identity (first/last name, phone, e-mail) and the
 * facility's position, so an admin approves in one click (owner account + clinic + link).
 */
export class ApplicationOwner1791600000017 implements MigrationInterface {
  name = 'ApplicationOwner1791600000017';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "clinic_applications"
        ADD COLUMN IF NOT EXISTS owner_first_name varchar(100),
        ADD COLUMN IF NOT EXISTS owner_last_name varchar(100),
        ADD COLUMN IF NOT EXISTS owner_phone varchar(20),
        ADD COLUMN IF NOT EXISTS owner_email varchar(255),
        ADD COLUMN IF NOT EXISTS wilaya varchar(60),
        ADD COLUMN IF NOT EXISTS latitude double precision,
        ADD COLUMN IF NOT EXISTS longitude double precision`);
    // The facility's own phone / e-mail become optional (the owner's are required).
    await q.query(`ALTER TABLE "clinic_applications" ALTER COLUMN phone DROP NOT NULL, ALTER COLUMN email DROP NOT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "clinic_applications"
        DROP COLUMN IF EXISTS owner_first_name,
        DROP COLUMN IF EXISTS owner_last_name,
        DROP COLUMN IF EXISTS owner_phone,
        DROP COLUMN IF EXISTS owner_email,
        DROP COLUMN IF EXISTS wilaya,
        DROP COLUMN IF EXISTS latitude,
        DROP COLUMN IF EXISTS longitude`);
  }
}
