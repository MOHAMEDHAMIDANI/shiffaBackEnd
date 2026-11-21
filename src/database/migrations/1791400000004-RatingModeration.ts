import { MigrationInterface, QueryRunner } from 'typeorm';

/** Reviews hidden by platform moderation (excluded from public lists and averages). */
export class RatingModeration1791400000004 implements MigrationInterface {
  name = 'RatingModeration1791400000004';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE ratings ADD COLUMN IF NOT EXISTS hidden_at timestamptz NULL`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE ratings DROP COLUMN IF EXISTS hidden_at`);
  }
}
