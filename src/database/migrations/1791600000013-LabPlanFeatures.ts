import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The laboratory portal is now one plan feature per menu item (lis_*). Existing laboratory and
 * hospital plans keep every lab page they had: the new keys are switched on for them (a key
 * missing from a plan counts as "off").
 */
const KEYS = ['lis_requests', 'lis_specimens', 'lis_worklist', 'lis_results', 'lis_reports', 'lis_catalog', 'lis_qc', 'lis_home_sampling', 'lis_analyzers'];

export class LabPlanFeatures1791600000013 implements MigrationInterface {
  name = 'LabPlanFeatures1791600000013';

  public async up(q: QueryRunner): Promise<void> {
    const on = JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, true])));
    await q.query(
      `UPDATE subscription_plan SET features = COALESCE(features, '{}'::jsonb) || $1::jsonb
        WHERE tier::text IN ('LABORATORY', 'HOSPITAL')`,
      [on],
    );
    // Plans that include lab departments (a clinic plan with laboratories allowed).
    await q.query(
      `UPDATE subscription_plan SET features = COALESCE(features, '{}'::jsonb) || $1::jsonb
        WHERE (COALESCE(max_laboratories, 0) > 0 OR id IN (${LabPlanFeatures1791600000013.plansWithLabDepartments}))
          AND tier::text NOT IN ('LABORATORY', 'HOSPITAL')`,
      [on],
    );
  }

  /** Plans of clinics / hospitals that already run an internal lab department. */
  public static plansWithLabDepartments = `SELECT DISTINCT cs.plan_id FROM clinic_subscription cs
      JOIN clinic d ON d.parent_clinic_id = cs.clinic_id AND d.facility_type::text = 'LABORATORY'`;

  public async down(q: QueryRunner): Promise<void> {
    for (const k of KEYS) await q.query(`UPDATE subscription_plan SET features = features - $1`, [k]);
  }
}
