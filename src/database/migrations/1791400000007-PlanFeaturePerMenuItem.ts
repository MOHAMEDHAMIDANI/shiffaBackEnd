import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Plans now have one feature per portal menu item. Bring existing plans up to
 * date WITHOUT hiding anything that facilities can use today:
 *  1. every newly gated item is switched ON in every existing plan
 *     (only when the key is absent — explicit settings are kept);
 *  2. clinic-type plans written with old keys (chat / visit / videoConsultation)
 *     get the care features the clinic portal checks.
 * Admins then switch items off per plan in the admin portal.
 */
const NEW_KEYS = [
  'planning',
  'imaging_orders',
  'lab_orders',
  'medication_catalog',
  'dispensing',
  'pharmacy_pos',
  'pharmacy_cash',
  'pharmacy_catalog',
  'pharmacy_purchasing',
  'pharmacy_sales',
  'pharmacy_returns',
  'pharmacy_credits',
  'pharmacy_chifa',
  'pharmacy_import',
  'radiology_requests',
  'radiology_scheduling',
  'radiology_worklist',
  'radiology_reports',
  'radiology_templates',
  'radiology_reading',
  'chat',
];
const CLINIC_CORE = [
  'patient_management',
  'appointments',
  'queue_management',
  'medical_records',
  'doctor_management',
  'schedule_management',
  'staff_management',
];

export class PlanFeaturePerMenuItem1791400000007 implements MigrationInterface {
  name = 'PlanFeaturePerMenuItem1791400000007';

  public async up(q: QueryRunner): Promise<void> {
    const missingOn = (keys: string[]) =>
      `jsonb_build_object(${keys.map((k) => `'${k}', true`).join(', ')})`;
    // Existing values win: (defaults || current) keeps whatever is already set.
    await q.query(
      `UPDATE subscription_plan SET features = ${missingOn(NEW_KEYS)} || COALESCE(features, '{}'::jsonb)`,
    );
    await q.query(
      `UPDATE subscription_plan SET features = ${missingOn(CLINIC_CORE)} || COALESCE(features, '{}'::jsonb)
        WHERE tier IN ('SOLO', 'CLINIC', 'HOSPITAL')`,
    );
  }

  public async down(): Promise<void> {
    // Data repair only: nothing to undo safely.
  }
}
