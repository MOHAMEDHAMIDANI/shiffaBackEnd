import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * A doctor hands a patient a lab / imaging order "on paper" (no facility chosen): the patient
 * (and their family) is offered, like for pharmacies, the nearby labs / imaging centers that
 * do it, with price and next slot, and can send / book it in one step.
 */
export class OrderPlacePrompt1791600000012 implements MigrationInterface {
  name = 'OrderPlacePrompt1791600000012';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS order_place_prompt (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id uuid NOT NULL REFERENCES ancillary_order(id) ON DELETE CASCADE,
        user_id uuid NOT NULL,
        status varchar(12) NOT NULL DEFAULT 'PENDING',
        created_at timestamptz NOT NULL DEFAULT now(),
        resolved_at timestamptz NULL,
        CONSTRAINT uq_order_place_prompt UNIQUE (order_id, user_id),
        CONSTRAINT ck_order_place_prompt_status CHECK (status IN ('PENDING', 'ACTED', 'DISMISSED'))
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_order_place_prompt_user ON order_place_prompt (user_id, status)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS order_place_prompt`);
  }
}
