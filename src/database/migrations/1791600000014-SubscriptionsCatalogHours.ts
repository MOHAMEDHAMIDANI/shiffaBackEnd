import { MigrationInterface, QueryRunner } from 'typeorm';
import { PLAN_FEATURE_KEYS, PLAN_TIER_DEFAULTS } from 'src/subscription/plan-defaults';

/**
 * 1. One subscription per facility: a department (lab / imaging / pharmacy inside a clinic or
 *    hospital) works under its facility's plan, so a department's own subscription row is removed
 *    (its custom terms move to the facility when the facility has none for that plan).
 * 2. Every plan lists every feature: a key missing from a plan takes the default of its tier
 *    (explicit on / off values are kept). The server now checks these features.
 * 3. Machine hours can be set for one exam: radiology_exam_schedule.exam_id (null = every exam
 *    of the modality).
 * 4. radiology_exam.price_list_item_id was never used: removed (the exam price is the price).
 * 5. DICOM files deposited from outside (.dcm / .zip) are typed as DICOM so the viewer opens them.
 */
export class SubscriptionsCatalogHours1791600000014 implements MigrationInterface {
  name = 'SubscriptionsCatalogHours1791600000014';

  public async up(q: QueryRunner): Promise<void> {
    // 1. Departments: custom terms to the facility, then drop the department's own row.
    await q.query(`
      INSERT INTO clinic_plan_override (clinic_id, plan_id, max_doctors, max_branches, max_pharmacies,
                                        max_laboratories, max_radiologies, features, yearly_price_dzd, notes)
      SELECT c.parent_clinic_id, ps.plan_id, o.max_doctors, o.max_branches, o.max_pharmacies,
             o.max_laboratories, o.max_radiologies, o.features, o.yearly_price_dzd, o.notes
        FROM clinic_plan_override o
        JOIN clinic c ON c.id = o.clinic_id AND c.parent_clinic_id IS NOT NULL
        JOIN clinic_subscription ps ON ps.clinic_id = c.parent_clinic_id
       WHERE NOT EXISTS (SELECT 1 FROM clinic_plan_override x
                          WHERE x.clinic_id = c.parent_clinic_id AND x.plan_id = ps.plan_id)
      ON CONFLICT DO NOTHING`);
    await q.query(`DELETE FROM clinic_plan_override o USING clinic c
                    WHERE c.id = o.clinic_id AND c.parent_clinic_id IS NOT NULL`);
    await q.query(`DELETE FROM clinic_subscription s USING clinic c
                    WHERE c.id = s.clinic_id AND c.parent_clinic_id IS NOT NULL`);

    // 2. Missing feature keys get their tier default (existing values win).
    const plans: Array<{ id: string; tier: string }> = await q.query(
      `SELECT id, tier::text AS tier FROM subscription_plan`,
    );
    for (const p of plans) {
      const defaults = (PLAN_TIER_DEFAULTS as any)[p.tier]?.features ?? {};
      const full = Object.fromEntries(PLAN_FEATURE_KEYS.map((k) => [k, defaults[k] === true]));
      await q.query(
        `UPDATE subscription_plan SET features = $2::jsonb || COALESCE(features, '{}'::jsonb) WHERE id = $1`,
        [p.id, JSON.stringify(full)],
      );
    }

    // 3. Hours for one exam.
    await q.query(`ALTER TABLE radiology_exam_schedule
                     ADD COLUMN IF NOT EXISTS exam_id uuid NULL REFERENCES radiology_exam(id) ON DELETE CASCADE`);
    await q.query(`CREATE INDEX IF NOT EXISTS idx_radiology_exam_schedule_exam ON radiology_exam_schedule (exam_id)`);

    // 4. Dead column.
    await q.query(`ALTER TABLE radiology_exam DROP COLUMN IF EXISTS price_list_item_id`);

    // 5. External DICOM deposits (document type is not encrypted; tags are, and are left alone).
    await q.query(`UPDATE medical_document SET "documentType" = 'DICOM_ARCHIVE'
                    WHERE "documentType" = 'imaging' AND lower("fileExtension") IN ('dcm', 'dicom', 'zip')`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE radiology_exam ADD COLUMN IF NOT EXISTS price_list_item_id uuid NULL`);
    await q.query(`DROP INDEX IF EXISTS idx_radiology_exam_schedule_exam`);
    await q.query(`ALTER TABLE radiology_exam_schedule DROP COLUMN IF EXISTS exam_id`);
    // Removed department subscriptions and filled feature keys are not restored.
  }
}
