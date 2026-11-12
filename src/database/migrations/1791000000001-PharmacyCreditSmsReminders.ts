import { MigrationInterface, QueryRunner } from 'typeorm';

/** Automatic SMS reminders for customer credit (plan step 13), off by default. */
export class PharmacyCreditSmsReminders1791000000001 implements MigrationInterface {
  name = 'PharmacyCreditSmsReminders1791000000001';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE pharmacy_settings ADD COLUMN IF NOT EXISTS credit_sms_reminders boolean NOT NULL DEFAULT false`);
    await q.query(`ALTER TABLE pharmacy_settings ADD COLUMN IF NOT EXISTS credit_sms_after_days int NOT NULL DEFAULT 30`);
    await q.query(`ALTER TABLE pharmacy_settings ADD COLUMN IF NOT EXISTS credit_sms_every_days int NOT NULL DEFAULT 15`);
    await q.query(`ALTER TABLE pharmacy_customer_account ADD COLUMN IF NOT EXISTS last_sms_reminder_at timestamptz NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE pharmacy_customer_account DROP COLUMN IF EXISTS last_sms_reminder_at`);
    await q.query(`ALTER TABLE pharmacy_settings DROP COLUMN IF EXISTS credit_sms_every_days`);
    await q.query(`ALTER TABLE pharmacy_settings DROP COLUMN IF EXISTS credit_sms_after_days`);
    await q.query(`ALTER TABLE pharmacy_settings DROP COLUMN IF EXISTS credit_sms_reminders`);
  }
}
