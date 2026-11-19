import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RIS v2, phase 0.
 *
 * radiology_result.order_id was UNIQUE (three overlapping constraints), but an
 * addendum is stored as a new row with the same order_id, so addenda always
 * failed. Uniqueness now applies only to the original report
 * (parent_result_id IS NULL); addenda may share the order_id.
 *
 * Also stops new non-radiology orders from defaulting to mwl_sync_status=PENDING
 * and clears the flag on existing non-radiology orders, so the DICOM agent
 * never sees lab/pharmacy orders.
 */
export class RisV2Phase01791100000000 implements MigrationInterface {
  name = 'RisV2Phase01791100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "radiology_result" DROP CONSTRAINT IF EXISTS "UQ_26a904f34a67486fecd107b6bcd"`);
    await q.query(`ALTER TABLE "radiology_result" DROP CONSTRAINT IF EXISTS "REL_26a904f34a67486fecd107b6bc"`);
    await q.query(`DROP INDEX IF EXISTS "public"."UQ_radiology_result_order"`);
    // Any other unique rule on order_id alone (name differs between databases).
    await q.query(`
      DO $$
      DECLARE r record;
      BEGIN
        FOR r IN
          SELECT con.conname FROM pg_constraint con
          JOIN pg_class c ON c.oid = con.conrelid
          JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(con.conkey)
          WHERE c.relname = 'radiology_result' AND con.contype = 'u'
            AND array_length(con.conkey, 1) = 1 AND a.attname = 'order_id'
        LOOP
          EXECUTE format('ALTER TABLE "radiology_result" DROP CONSTRAINT %I', r.conname);
        END LOOP;
        FOR r IN
          SELECT i.relname FROM pg_index x
          JOIN pg_class i ON i.oid = x.indexrelid
          JOIN pg_class c ON c.oid = x.indrelid
          JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = x.indkey[0]
          WHERE c.relname = 'radiology_result' AND x.indisunique AND NOT x.indisprimary
            AND x.indnatts = 1 AND x.indpred IS NULL AND a.attname = 'order_id'
            AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conindid = x.indexrelid)
        LOOP
          EXECUTE format('DROP INDEX %I', r.relname);
        END LOOP;
      END $$;
    `);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_radiology_result_original" ON "radiology_result" ("order_id") WHERE "parent_result_id" IS NULL`,
    );

    await q.query(`ALTER TABLE "ancillary_order" ALTER COLUMN "mwl_sync_status" DROP DEFAULT`);
    await q.query(
      `UPDATE "ancillary_order" SET "mwl_sync_status" = NULL WHERE "type" <> 'RADIOLOGY' AND "mwl_sync_status" IS NOT NULL`,
    );
    // Radiology orders that are already finished or cancelled must never be pushed to a scanner.
    await q.query(
      `UPDATE "ancillary_order" SET "mwl_sync_status" = NULL
       WHERE "type" = 'RADIOLOGY' AND "mwl_sync_status" = 'PENDING'
         AND "status" IN ('RESULT_READY', 'COMPLETED', 'REJECTED', 'CANCELLED')`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "ancillary_order" ALTER COLUMN "mwl_sync_status" SET DEFAULT 'PENDING'`);
    await q.query(`DROP INDEX IF EXISTS "public"."UQ_radiology_result_original"`);
    // Re-adding the strict unique index fails if addenda exist; remove them first in that case.
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_radiology_result_order" ON "radiology_result" ("order_id")`);
  }
}
