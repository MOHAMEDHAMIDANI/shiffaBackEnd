import { staff_permission } from 'src/common/enum/all.enum';

export interface StaffPermissionCatalogEntry {
  permission: staff_permission;
  /** Subscription plan feature key required for this permission to be assignable. */
  requiredFeature: string | null;
  labelKey: string;
}

/**
 * Maps each staff permission to a subscription feature (when applicable).
 * Permissions with requiredFeature=null are always assignable on any active plan.
 */
export const STAFF_PERMISSION_CATALOG: StaffPermissionCatalogEntry[] = [
  {
    permission: staff_permission.MANAGE_STAFF,
    requiredFeature: 'staff_management',
    labelKey: 'manage_staff',
  },
  {
    permission: staff_permission.MANAGE_SETTINGS,
    requiredFeature: null,
    labelKey: 'manage_settings',
  },
  {
    permission: staff_permission.MANAGE_QUEUE,
    requiredFeature: 'queue_management',
    labelKey: 'manage_queue',
  },
  {
    permission: staff_permission.MANAGE_APPOINTMENTS,
    requiredFeature: 'appointments',
    labelKey: 'manage_appointments',
  },
  {
    permission: staff_permission.VIEW_MEDICAL_RECORDS,
    requiredFeature: 'medical_records',
    labelKey: 'view_medical_records',
  },
  {
    permission: staff_permission.EDIT_MEDICAL_RECORDS,
    requiredFeature: 'medical_records',
    labelKey: 'edit_medical_records',
  },
  {
    permission: staff_permission.MANAGE_BILLING,
    requiredFeature: 'billing',
    labelKey: 'manage_billing',
  },
  {
    permission: staff_permission.MANAGE_STOCK,
    requiredFeature: 'inventory',
    labelKey: 'manage_stock',
  },
  {
    permission: staff_permission.MANAGE_SCHEDULES,
    requiredFeature: 'schedule_management',
    labelKey: 'manage_schedules',
  },
  {
    permission: staff_permission.MANAGE_INPATIENT,
    requiredFeature: 'inpatient',
    labelKey: 'manage_inpatient',
  },
];

/** Legacy plan feature keys still stored on older subscriptions. */
export const LEGACY_FEATURE_ALIASES: Record<string, string[]> = {
  patient_management: ['visit'],
  medical_records: ['visit'],
  appointments: ['visit'],
  queue_management: ['visit'],
};

export function isPlanFeatureEnabled(
  features: Record<string, boolean> | null | undefined,
  featureKey: string | null,
): boolean {
  if (!featureKey) return true;
  if (!features) return false;
  if (features[featureKey] === true) return true;
  const aliases = LEGACY_FEATURE_ALIASES[featureKey];
  if (aliases?.some((k) => features[k] === true)) return true;
  return false;
}

export function getAssignablePermissionsForPlan(
  features: Record<string, boolean> | null | undefined,
): staff_permission[] {
  return STAFF_PERMISSION_CATALOG.filter((entry) =>
    isPlanFeatureEnabled(features, entry.requiredFeature),
  ).map((e) => e.permission);
}

export function filterPermissionsByPlan(
  permissions: staff_permission[] | undefined,
  features: Record<string, boolean> | null | undefined,
): staff_permission[] {
  if (!permissions?.length) return [];
  const allowed = new Set(getAssignablePermissionsForPlan(features));
  return permissions.filter((p) => allowed.has(p));
}
