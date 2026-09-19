import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddStockMovementReturnFields1788478023191
  implements MigrationInterface
{
  name = 'AddStockMovementReturnFields1788478023191';

  // Run outside any wrapping transaction so each DDL statement is independent
  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Create enums only if they don't exist
    await queryRunner.query(`
            DO $$ BEGIN
                CREATE TYPE "public"."clinic_stock_movement_itemtype_enum" AS ENUM('SUPPLY', 'MEDICATION');
            EXCEPTION WHEN duplicate_object THEN NULL;
            END $$;
        `);
    await queryRunner.query(`
            DO $$ BEGIN
                CREATE TYPE "public"."clinic_stock_movement_type_enum" AS ENUM('RESTOCK', 'WITHDRAW', 'RETURN', 'ADJUSTMENT');
            EXCEPTION WHEN duplicate_object THEN NULL;
            END $$;
        `);

    // 2. Create table (idempotent)
    await queryRunner.query(`
            CREATE TABLE IF NOT EXISTS "clinic_stock_movement" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "clinic_id" uuid NOT NULL,
                "branch_id" uuid,
                "itemType" "public"."clinic_stock_movement_itemtype_enum" NOT NULL DEFAULT 'SUPPLY',
                "item_id" character varying NOT NULL,
                "type" "public"."clinic_stock_movement_type_enum" NOT NULL,
                "quantity" integer NOT NULL,
                "previousQuantity" integer NOT NULL DEFAULT 0,
                "newQuantity" integer NOT NULL DEFAULT 0,
                "user_id" uuid,
                "recipient_user_id" uuid,
                "reason" character varying(100),
                "notes" text,
                "needsReturn" boolean NOT NULL DEFAULT false,
                "isReturned" boolean NOT NULL DEFAULT false,
                "parent_movement_id" uuid,
                "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                CONSTRAINT "PK_2f242e55eea4c1bdd182422f068" PRIMARY KEY ("id")
            )
        `);

    // 3. Indexes
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_b30ee411c6cd5256450341000b" ON "clinic_stock_movement" ("clinic_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_05d3fabcf7bd04ef31513cd12d" ON "clinic_stock_movement" ("branch_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_c0e9a90f9374dc86ff74066c64" ON "clinic_stock_movement" ("item_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_af72a1ad222f2f2470b97fd45d" ON "clinic_stock_movement" ("user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_1fff017acf05cd59f82bd3fc21" ON "clinic_stock_movement" ("recipient_user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_82bcff69e61b8d2a364b93b043" ON "clinic_stock_movement" ("parent_movement_id")`,
    );

    // 4. Add new columns if they don't exist yet (for existing table)
    await queryRunner.query(
      `ALTER TABLE "clinic_stock_movement" ADD COLUMN IF NOT EXISTS "needsReturn" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_stock_movement" ADD COLUMN IF NOT EXISTS "isReturned" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_stock_movement" ADD COLUMN IF NOT EXISTS "parent_movement_id" uuid`,
    );

    // 5. FK constraints (safe to re-run)
    await queryRunner.query(`
            DO $$ BEGIN
                ALTER TABLE "clinic_stock_movement" ADD CONSTRAINT "FK_b30ee411c6cd5256450341000b8"
                    FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE;
            EXCEPTION WHEN duplicate_object THEN NULL;
            END $$;
        `);
    await queryRunner.query(`
            DO $$ BEGIN
                ALTER TABLE "clinic_stock_movement" ADD CONSTRAINT "FK_05d3fabcf7bd04ef31513cd12d6"
                    FOREIGN KEY ("branch_id") REFERENCES "clinic_branch"("id") ON DELETE SET NULL;
            EXCEPTION WHEN duplicate_object THEN NULL;
            END $$;
        `);
    await queryRunner.query(`
            DO $$ BEGIN
                ALTER TABLE "clinic_stock_movement" ADD CONSTRAINT "FK_af72a1ad222f2f2470b97fd45d3"
                    FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL;
            EXCEPTION WHEN duplicate_object THEN NULL;
            END $$;
        `);
    await queryRunner.query(`
            DO $$ BEGIN
                ALTER TABLE "clinic_stock_movement" ADD CONSTRAINT "FK_1fff017acf05cd59f82bd3fc218"
                    FOREIGN KEY ("recipient_user_id") REFERENCES "user"("id") ON DELETE SET NULL;
            EXCEPTION WHEN duplicate_object THEN NULL;
            END $$;
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "clinic_stock_movement" DROP CONSTRAINT IF EXISTS "FK_1fff017acf05cd59f82bd3fc218"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_stock_movement" DROP CONSTRAINT IF EXISTS "FK_af72a1ad222f2f2470b97fd45d3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_stock_movement" DROP CONSTRAINT IF EXISTS "FK_05d3fabcf7bd04ef31513cd12d6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_stock_movement" DROP CONSTRAINT IF EXISTS "FK_b30ee411c6cd5256450341000b8"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_82bcff69e61b8d2a364b93b043"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_1fff017acf05cd59f82bd3fc21"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_af72a1ad222f2f2470b97fd45d"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_c0e9a90f9374dc86ff74066c64"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_05d3fabcf7bd04ef31513cd12d"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_b30ee411c6cd5256450341000b"`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS "clinic_stock_movement"`);
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."clinic_stock_movement_type_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."clinic_stock_movement_itemtype_enum"`,
    );
  }
}
