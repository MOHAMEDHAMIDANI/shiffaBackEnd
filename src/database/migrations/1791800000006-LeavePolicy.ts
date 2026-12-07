import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Leave policy per facility + one balance engine for doctors and staff:
 * - leave_policy (one per clinic): days a year, earned monthly / yearly, maximum
 *   balance, leave types that use the balance, days of advance. Every existing
 *   facility gets the default now; its created_at is when members whose balance
 *   predates it start earning (they keep the days they already have).
 * - ledgers hold days to the hundredth (monthly earning: 2.5 days);
 * - cycle_key: one row per earned period (and per leave for staff), never twice.
 */
export class LeavePolicy1791800000006 implements MigrationInterface {
  name = 'LeavePolicy1791800000006';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS leave_policy (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        clinic_id uuid NOT NULL,
        annual_days numeric(5,2) NOT NULL DEFAULT 30,
        accrual varchar(10) NOT NULL DEFAULT 'MONTHLY',
        max_balance numeric(5,2) NOT NULL DEFAULT 45,
        consuming_types text[] NOT NULL DEFAULT '{VACATION,PERSONAL,EMERGENCY}',
        advance_days numeric(5,2) NOT NULL DEFAULT 0,
        updated_by uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_leave_policy_clinic ON leave_policy (clinic_id)`);
    await q.query(`INSERT INTO leave_policy (clinic_id) SELECT id FROM clinic ON CONFLICT (clinic_id) DO NOTHING`);

    // doctors: days to the hundredth, period key
    await q.query(`ALTER TABLE leave_credit_transactions ALTER COLUMN "change" TYPE numeric(7,2)`);
    await q.query(`ALTER TABLE leave_credit_transactions ALTER COLUMN "balanceAfter" TYPE numeric(7,2)`);
    await q.query(`ALTER TABLE leave_credit_transactions ADD COLUMN IF NOT EXISTS cycle_key varchar(40) NULL`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_leave_credit_cycle ON leave_credit_transactions (branch_association_id, cycle_key) WHERE cycle_key IS NOT NULL`,
    );
    await q.query(`ALTER TABLE doctor_branch_associations ALTER COLUMN "leaveCredits" TYPE numeric(7,2)`);
    // days kept only in the cached column (no ledger rows): written as an opening
    // row dated just before the facility's policy, so the doctor keeps them and
    // earns from the policy's start (the ledger is now the only source)
    await q.query(`
      INSERT INTO leave_credit_transactions
        (doctor_id, branch_association_id, "change", "balanceAfter", "transactionType", reason, "createdAt")
      SELECT a.doctor_id, a.id, a."leaveCredits", a."leaveCredits", 'ADJUSTMENT',
             'Solde repris (avant la politique de congés)',
             coalesce(p.created_at, now()) - interval '1 second'
        FROM doctor_branch_associations a
        JOIN clinic_branch b ON b.id = a.branch_id
        LEFT JOIN leave_policy p ON p.clinic_id = b.clinic_id
       WHERE a."leaveCredits" > 0
         AND NOT EXISTS (SELECT 1 FROM leave_credit_transactions t WHERE t.branch_association_id = a.id)`);

    // staff
    await q.query(`ALTER TABLE staff_leave_credit_transaction ALTER COLUMN amount TYPE numeric(7,2)`);
    await q.query(`ALTER TABLE staff_leave_credit_transaction ADD COLUMN IF NOT EXISTS cycle_key varchar(60) NULL`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_leave_credit_cycle ON staff_leave_credit_transaction (staff_id, cycle_key) WHERE cycle_key IS NOT NULL`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS uq_staff_leave_credit_cycle`);
    await q.query(`ALTER TABLE staff_leave_credit_transaction DROP COLUMN IF EXISTS cycle_key`);
    await q.query(`ALTER TABLE staff_leave_credit_transaction ALTER COLUMN amount TYPE numeric(5,1)`);
    await q.query(`ALTER TABLE doctor_branch_associations ALTER COLUMN "leaveCredits" TYPE int USING round("leaveCredits")`);
    await q.query(`DROP INDEX IF EXISTS uq_leave_credit_cycle`);
    await q.query(`ALTER TABLE leave_credit_transactions DROP COLUMN IF EXISTS cycle_key`);
    await q.query(`ALTER TABLE leave_credit_transactions ALTER COLUMN "balanceAfter" TYPE int USING round("balanceAfter")`);
    await q.query(`ALTER TABLE leave_credit_transactions ALTER COLUMN "change" TYPE int USING round("change")`);
    await q.query(`DROP TABLE IF EXISTS leave_policy`);
  }
}
