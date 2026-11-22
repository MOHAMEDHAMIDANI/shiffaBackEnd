import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Patient → doctor chat requests. A patient without a care relationship with
 * the doctor (treating link or past visit) sends a request with one message;
 * the conversation stays PENDING until the doctor accepts (or replies).
 * Existing conversations are ACTIVE.
 */
export class ChatRequests1791300000002 implements MigrationInterface {
  name = 'ChatRequests1791300000002';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE conversation
        ADD COLUMN IF NOT EXISTS request_status varchar(12) NOT NULL DEFAULT 'ACTIVE',
        ADD COLUMN IF NOT EXISTS requested_by uuid NULL,
        ADD COLUMN IF NOT EXISTS responded_at timestamptz NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_conversation_request_status ON conversation (request_status) WHERE request_status <> 'ACTIVE'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS idx_conversation_request_status`);
    await q.query(`
      ALTER TABLE conversation
        DROP COLUMN IF EXISTS responded_at,
        DROP COLUMN IF EXISTS requested_by,
        DROP COLUMN IF EXISTS request_status`);
  }
}
