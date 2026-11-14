import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Creates the staff_leave_credit_transaction table which tracks leave credit
 * balances for clinic staff members (mirrors the doctor leave credit system).
 */
export class AddStaffLeaveCreditTable1789700000005
  implements MigrationInterface
{
  name = 'AddStaffLeaveCreditTable1789700000005';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create enum type (idempotent)
    await queryRunner.query(`
      DO $$ BEGIN
        CREATE TYPE "staff_leave_credit_transaction_transactiontype_enum"
          AS ENUM ('GRANT', 'DEDUCT', 'RESET');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "staff_leave_credit_transaction" (
        "id"               uuid                NOT NULL DEFAULT gen_random_uuid(),
        "staff_id"         uuid                NOT NULL,
        "amount"           numeric(5, 1)       NOT NULL,
        "transactionType"  "staff_leave_credit_transaction_transactiontype_enum" NOT NULL,
        "reason"           text                DEFAULT NULL,
        "granted_by_id"    uuid                DEFAULT NULL,
        "createdAt"        timestamptz         NOT NULL DEFAULT now(),
        CONSTRAINT "PK_staff_leave_credit_transaction" PRIMARY KEY ("id"),
        CONSTRAINT "FK_staff_leave_credit_staff"
          FOREIGN KEY ("staff_id") REFERENCES "clinic_staff"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_staff_leave_credit_granted_by"
          FOREIGN KEY ("granted_by_id") REFERENCES "user"("id") ON DELETE SET NULL
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_staff_leave_credit_staff_id"
        ON "staff_leave_credit_transaction" ("staff_id");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TABLE IF EXISTS "staff_leave_credit_transaction"`,
    );
    await queryRunner.query(`
      DROP TYPE IF EXISTS "staff_leave_credit_transaction_transactiontype_enum";
    `);
  }
}
