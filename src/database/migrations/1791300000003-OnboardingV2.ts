import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Onboarding v2: page tours + portal "Getting started" checklist.
 * Progress is per user, portal, facility and tour; the old single-row
 * onboarding_progress table is left untouched (no longer used).
 */
export class OnboardingV21791300000003 implements MigrationInterface {
  name = 'OnboardingV21791300000003';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS onboarding_tour_progress (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL,
        portal varchar(20) NOT NULL,
        facility_key varchar(40) NOT NULL DEFAULT '',
        tour_id varchar(80) NOT NULL,
        status varchar(12) NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_onboarding_tour_progress
        ON onboarding_tour_progress (user_id, portal, facility_key, tour_id)`);
    await q.query(`
      CREATE TABLE IF NOT EXISTS onboarding_prefs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL UNIQUE,
        auto_offer boolean NOT NULL DEFAULT true,
        checklist_dismissed jsonb NOT NULL DEFAULT '[]',
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS onboarding_prefs`);
    await q.query(`DROP TABLE IF EXISTS onboarding_tour_progress`);
  }
}
