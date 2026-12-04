import { SubscriptionPlanTier } from 'src/common/enum/all.enum';

/**
 * Every plan feature, one per menu item (or group of pages) of the facility
 * portals. A plan (or a facility's custom terms) switches each one on or off;
 * the portal menus, page access (frontend) and the feature guard (backend,
 * `@RequireFeature`) all read these keys. Dashboards, Manage, Profile and
 * Settings are always available and have no feature.
 *
 * group: where the switch is shown in the admin portal.
 * Keep in sync with the menus: composables/useMenuItems.ts,
 * usePharmacyMenuItems.ts, useRadiologyMenuItems.ts, useLabMenuItems.ts (frontend).
 */
export const PLAN_FEATURES = [
  // Care (clinic / hospital portal)
  { key: 'patient_management', group: 'care' },
  { key: 'appointments', group: 'care' },
  { key: 'planning', group: 'care' },
  { key: 'queue_management', group: 'care' },
  { key: 'medical_records', group: 'care' },
  { key: 'doctor_management', group: 'care' },
  { key: 'schedule_management', group: 'care' },
  { key: 'online_consultancy', group: 'care' },
  { key: 'inpatient', group: 'care' },
  // Orders & catalogs (clinic / hospital portal)
  { key: 'imaging_orders', group: 'orders' },
  { key: 'lab_orders', group: 'orders' },
  { key: 'medication_catalog', group: 'orders' },
  // Pharmacy portal (and the hospital's pharmacy department)
  { key: 'dispensing', group: 'pharmacy' },
  { key: 'pharmacy_pos', group: 'pharmacy' },
  { key: 'pharmacy_cash', group: 'pharmacy' },
  { key: 'pharmacy_catalog', group: 'pharmacy' },
  { key: 'pharmacy_purchasing', group: 'pharmacy' },
  { key: 'pharmacy_sales', group: 'pharmacy' },
  { key: 'pharmacy_returns', group: 'pharmacy' },
  { key: 'pharmacy_credits', group: 'pharmacy' },
  { key: 'pharmacy_chifa', group: 'pharmacy' },
  { key: 'pharmacy_import', group: 'pharmacy' },
  // Radiology portal (and the hospital's imaging department)
  { key: 'radiology_requests', group: 'radiology' },
  { key: 'radiology_scheduling', group: 'radiology' },
  { key: 'radiology_worklist', group: 'radiology' },
  { key: 'radiology_reports', group: 'radiology' },
  { key: 'radiology_templates', group: 'radiology' },
  { key: 'radiology_reading', group: 'radiology' },
  // Laboratory portal (and the hospital's lab department)
  { key: 'lis_requests', group: 'laboratory' },
  { key: 'lis_specimens', group: 'laboratory' },
  { key: 'lis_worklist', group: 'laboratory' },
  { key: 'lis_results', group: 'laboratory' },
  { key: 'lis_reports', group: 'laboratory' },
  { key: 'lis_catalog', group: 'laboratory' },
  { key: 'lis_qc', group: 'laboratory' },
  { key: 'lis_home_sampling', group: 'laboratory' },
  { key: 'lis_analyzers', group: 'laboratory' },
  // Management (every portal)
  { key: 'staff_management', group: 'management' },
  { key: 'billing', group: 'management' },
  { key: 'inventory', group: 'management' },
  { key: 'analytics', group: 'management' },
  { key: 'chat', group: 'management' },
] as const;

export const PLAN_FEATURE_KEYS = PLAN_FEATURES.map((f) => f.key);

export interface PlanTierDefaults {
  maxDoctors: number;
  maxBranches: number;
  maxPharmacies: number;
  maxLaboratories: number;
  maxRadiologies: number;
  features: Record<string, boolean>;
}

const on = (...keys: string[]) =>
  Object.fromEntries(PLAN_FEATURE_KEYS.map((k) => [k, keys.includes(k)]));

const CARE = [
  'patient_management',
  'appointments',
  'planning',
  'queue_management',
  'medical_records',
  'doctor_management',
  'schedule_management',
];
const ORDERS = ['imaging_orders', 'lab_orders', 'medication_catalog'];
const PHARMACY = PLAN_FEATURES.filter((f) => f.group === 'pharmacy').map(
  (f) => f.key as string,
);
const RADIOLOGY = PLAN_FEATURES.filter((f) => f.group === 'radiology').map(
  (f) => f.key as string,
);
const LABORATORY = PLAN_FEATURES.filter((f) => f.group === 'laboratory').map(
  (f) => f.key as string,
);

/**
 * Defaults per plan type: used by the seeder for the first plans, and by the
 * admin portal to pre-fill a new plan when its type is chosen.
 */
export const PLAN_TIER_DEFAULTS: Record<
  SubscriptionPlanTier,
  PlanTierDefaults
> = {
  [SubscriptionPlanTier.SOLO]: {
    maxDoctors: 1,
    maxBranches: 1,
    maxPharmacies: 0,
    maxLaboratories: 0,
    maxRadiologies: 0,
    features: on(...CARE, ...ORDERS, 'staff_management', 'billing', 'chat'),
  },
  [SubscriptionPlanTier.CLINIC]: {
    maxDoctors: 10,
    maxBranches: 2,
    maxPharmacies: 0,
    maxLaboratories: 0,
    maxRadiologies: 0,
    features: on(
      ...CARE,
      'online_consultancy',
      ...ORDERS,
      'staff_management',
      'billing',
      'inventory',
      'analytics',
      'chat',
    ),
  },
  // A hospital's internal pharmacy and imaging departments run on its plan.
  // Beds / inpatient are hospital-only; hospitals work with tickets, not appointments.
  [SubscriptionPlanTier.HOSPITAL]: {
    maxDoctors: 50,
    maxBranches: 5,
    maxPharmacies: 1,
    maxLaboratories: 2,
    maxRadiologies: 1,
    features: on(...PLAN_FEATURE_KEYS.filter((k) => k !== 'appointments')),
  },
  [SubscriptionPlanTier.PHARMACY]: {
    maxDoctors: 0,
    maxBranches: 1,
    maxPharmacies: 0,
    maxLaboratories: 0,
    maxRadiologies: 0,
    features: on(
      ...PHARMACY,
      'schedule_management',
      'staff_management',
      'billing',
      'inventory',
      'analytics',
      'chat',
    ),
  },
  // Laboratory: every LIS page, biologists (doctor management), patients, billing.
  [SubscriptionPlanTier.LABORATORY]: {
    maxDoctors: 5,
    maxBranches: 1,
    maxPharmacies: 0,
    maxLaboratories: 0,
    maxRadiologies: 0,
    features: on(
      ...LABORATORY,
      'chat',
      'billing',
      'inventory',
      'staff_management',
      'analytics',
      'patient_management',
      'medical_records',
      'queue_management',
      'doctor_management',
    ),
  },
  [SubscriptionPlanTier.RADIOLOGY]: {
    maxDoctors: 10,
    maxBranches: 1,
    maxPharmacies: 0,
    maxLaboratories: 0,
    maxRadiologies: 0,
    features: on(
      ...RADIOLOGY,
      'patient_management',
      'queue_management',
      'medical_records',
      'doctor_management',
      'schedule_management',
      'staff_management',
      'billing',
      'analytics',
      'chat',
    ),
  },
};

const DEPARTMENT_GROUP: Record<string, { group: string; tier: SubscriptionPlanTier }> = {
  LABORATORY: { group: 'laboratory', tier: SubscriptionPlanTier.LABORATORY },
  RADIOLOGY: { group: 'radiology', tier: SubscriptionPlanTier.RADIOLOGY },
  PHARMACY: { group: 'pharmacy', tier: SubscriptionPlanTier.PHARMACY },
};

/**
 * Features of a department (lab / imaging / pharmacy inside a clinic or hospital): the parent
 * plan's, plus — when that plan switches on no feature of the department's group — the group
 * from the department kind's default plan.
 */
export function withDepartmentGroup(
  features: Record<string, boolean>,
  departmentType: string,
): Record<string, boolean> {
  const dept = DEPARTMENT_GROUP[departmentType];
  if (!dept) return features;
  const keys = PLAN_FEATURES.filter((f) => f.group === dept.group).map((f) => f.key as string);
  if (keys.some((k) => features?.[k] === true)) return features;
  const defaults = PLAN_TIER_DEFAULTS[dept.tier].features;
  const filled = { ...(features ?? {}) };
  for (const k of keys) filled[k] = !!defaults[k];
  return filled;
}
