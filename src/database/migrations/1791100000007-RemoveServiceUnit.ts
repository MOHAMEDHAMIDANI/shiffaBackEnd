import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Removes the abandoned "service unit" concept (internal mini-departments).
 * Facilities are clinics/branches; radiology uses a center-owned queue.
 * Dropping the columns also drops their foreign keys and indexes.
 */
export class RemoveServiceUnit1791100000007 implements MigrationInterface {
  name = 'RemoveServiceUnit1791100000007';

  public async up(q: QueryRunner): Promise<void> {
    for (const table of ['appointment', 'queue_session', 'ancillary_order', 'clinic_staff']) {
      await q.query(`ALTER TABLE "${table}" DROP COLUMN IF EXISTS "service_unit_id"`);
    }
    // Older unused link to the same table (no entity maps it).
    await q.query(`ALTER TABLE "ancillary_order" DROP COLUMN IF EXISTS "internal_department_id"`);
    // CASCADE only drops leftover foreign-key constraints pointing here, never other tables.
    await q.query(`DROP TABLE IF EXISTS "service_unit" CASCADE`);
    await q.query(`DROP TYPE IF EXISTS "public"."service_unit_type_enum"`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'service_unit_type_enum') THEN
          CREATE TYPE "public"."service_unit_type_enum" AS ENUM('PHARMACY', 'LABORATORY', 'RADIOLOGY', 'IMAGING');
        END IF;
      END $$;`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "service_unit" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "type" "public"."service_unit_type_enum" NOT NULL,
        "name" character varying(200) NOT NULL,
        "clinic_id" uuid NOT NULL REFERENCES "clinic"("id") ON DELETE CASCADE,
        "branch_id" uuid NOT NULL REFERENCES "clinic_branch"("id") ON DELETE CASCADE,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_6c4444af6adcea5cc44c2cd9e30" PRIMARY KEY ("id")
      )`);
    for (const table of ['appointment', 'queue_session', 'ancillary_order', 'clinic_staff']) {
      await q.query(`ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "service_unit_id" uuid`);
    }
  }
}
