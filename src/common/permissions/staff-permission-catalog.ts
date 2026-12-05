import { staff_permission, staff_role_type } from 'src/common/enum/all.enum';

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
    permission: staff_permission.MANAGE_DOCTORS,
    requiredFeature: 'doctor_management',
    labelKey: 'manage_doctors',
  },
  {
    permission: staff_permission.LAB_QUALITY,
    requiredFeature: 'lis_qc',
    labelKey: 'lab_quality',
  },
  {
    permission: staff_permission.LAB_HOME_VISITS,
    requiredFeature: 'lis_home_sampling',
    labelKey: 'lab_home_visits',
  },
  {
    permission: staff_permission.LAB_CATALOG,
    requiredFeature: 'lis_catalog',
    labelKey: 'lab_catalog',
  },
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
  {
    permission: staff_permission.USE_CHAT,
    requiredFeature: null,
    labelKey: 'use_chat',
  },
  {
    permission: staff_permission.MANAGE_LAB_ORDERS,
    requiredFeature: 'lis_requests',
    labelKey: 'manage_lab_orders',
  },
  {
    permission: staff_permission.UPDATE_LAB_RESULTS,
    requiredFeature: 'lis_results',
    labelKey: 'update_lab_results',
  },
  {
    permission: staff_permission.MANAGE_PRESCRIPTIONS,
    requiredFeature: null,
    labelKey: 'manage_prescriptions',
  },
  {
    permission: staff_permission.DISPENSE_MEDICATION,
    requiredFeature: null,
    labelKey: 'dispense_medication',
  },
  {
    permission: staff_permission.MANAGE_PHARMACY_STOCK,
    requiredFeature: null,
    labelKey: 'manage_pharmacy_stock',
  },
  {
    permission: staff_permission.MANAGE_IMAGING_ORDERS,
    requiredFeature: 'radiology_requests',
    labelKey: 'manage_imaging_orders',
  },
  {
    permission: staff_permission.UPLOAD_IMAGING_RESULTS,
    requiredFeature: 'radiology_worklist',
    labelKey: 'upload_imaging_results',
  },
  {
    permission: staff_permission.PERFORM_IMAGING,
    requiredFeature: 'radiology_worklist',
    labelKey: 'perform_imaging',
  },
  {
    permission: staff_permission.REPORT_IMAGING,
    requiredFeature: 'radiology_reports',
    labelKey: 'report_imaging',
  },
  {
    permission: staff_permission.MANAGE_DICOM_AGENT,
    requiredFeature: null,
    labelKey: 'manage_dicom_agent',
  },
  {
    permission: staff_permission.VIEW_ANALYTICS,
    requiredFeature: 'analytics',
    labelKey: 'view_analytics',
  },
  {
    permission: staff_permission.PHARMACY_POS,
    requiredFeature: null,
    labelKey: 'pharmacy_pos',
  },
  {
    permission: staff_permission.PHARMACY_CASH,
    requiredFeature: null,
    labelKey: 'pharmacy_cash',
  },
  {
    permission: staff_permission.PHARMACY_PURCHASING,
    requiredFeature: null,
    labelKey: 'pharmacy_purchasing',
  },
  {
    permission: staff_permission.PHARMACY_PRICING,
    requiredFeature: null,
    labelKey: 'pharmacy_pricing',
  },
  {
    permission: staff_permission.PHARMACY_CHIFA,
    requiredFeature: null,
    labelKey: 'pharmacy_chifa',
  },
  {
    permission: staff_permission.PHARMACY_CREDITS,
    requiredFeature: null,
    labelKey: 'pharmacy_credits',
  },
  {
    permission: staff_permission.PHARMACY_INVENTORY,
    requiredFeature: null,
    labelKey: 'pharmacy_inventory',
  },
  {
    permission: staff_permission.PHARMACY_REPORTS,
    requiredFeature: null,
    labelKey: 'pharmacy_reports',
  },
  {
    permission: staff_permission.PHARMACY_IMPORT,
    requiredFeature: null,
    labelKey: 'pharmacy_import',
  },
];

/** Granted to every clinic staff member regardless of role template. */
export const UNIVERSAL_STAFF_PERMISSIONS: staff_permission[] = [
  staff_permission.USE_CHAT,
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

export const DEFAULT_ROLE_PERMISSIONS: Record<string, staff_permission[]> = {
  [staff_role_type.CLINIC_ADMIN]: [
    staff_permission.MANAGE_STAFF,
    staff_permission.MANAGE_SETTINGS,
    staff_permission.MANAGE_QUEUE,
    staff_permission.MANAGE_APPOINTMENTS,
    staff_permission.VIEW_MEDICAL_RECORDS,
    staff_permission.EDIT_MEDICAL_RECORDS,
    staff_permission.MANAGE_BILLING,
    staff_permission.MANAGE_STOCK,
    staff_permission.MANAGE_SCHEDULES,
    staff_permission.MANAGE_INPATIENT,
    staff_permission.VIEW_ANALYTICS,
  ],
  [staff_role_type.NURSE]: [
    staff_permission.VIEW_MEDICAL_RECORDS,
    staff_permission.EDIT_MEDICAL_RECORDS,
    staff_permission.MANAGE_QUEUE,
    staff_permission.MANAGE_APPOINTMENTS,
    staff_permission.MANAGE_INPATIENT,
  ],
  [staff_role_type.RECEPTIONIST]: [
    staff_permission.MANAGE_QUEUE,
    staff_permission.MANAGE_APPOINTMENTS,
    staff_permission.MANAGE_BILLING,
    staff_permission.VIEW_MEDICAL_RECORDS,
    staff_permission.EDIT_MEDICAL_RECORDS,
  ],
  // Lab: the technician receives requests, collects tubes, enters results
  // and validates them technically; only a linked doctor (biologist) signs.
  [staff_role_type.LAB_TECHNICIAN]: [
    staff_permission.MANAGE_LAB_ORDERS,
    staff_permission.UPDATE_LAB_RESULTS,
    staff_permission.MANAGE_QUEUE,
    staff_permission.VIEW_MEDICAL_RECORDS,
    staff_permission.EDIT_MEDICAL_RECORDS,
  ],
  [staff_role_type.PHARMACIST]: [
    staff_permission.MANAGE_STOCK,
    staff_permission.MANAGE_BILLING,
    staff_permission.VIEW_MEDICAL_RECORDS,
    staff_permission.EDIT_MEDICAL_RECORDS,
    staff_permission.MANAGE_PRESCRIPTIONS,
    staff_permission.DISPENSE_MEDICATION,
    staff_permission.MANAGE_PHARMACY_STOCK,
    staff_permission.PHARMACY_POS,
    staff_permission.PHARMACY_CASH,
    staff_permission.PHARMACY_PURCHASING,
    staff_permission.PHARMACY_PRICING,
    staff_permission.PHARMACY_CHIFA,
    staff_permission.PHARMACY_CREDITS,
    staff_permission.PHARMACY_INVENTORY,
    staff_permission.PHARMACY_REPORTS,
  ],
  // Technicians: counter work only — no purchasing, pricing, Chifa, credits or reports.
  // Psychotrope dispensing is additionally restricted to PHARMACIST in the service layer.
  [staff_role_type.PHARMACY_TECHNICIAN]: [
    staff_permission.MANAGE_PRESCRIPTIONS,
    staff_permission.DISPENSE_MEDICATION,
    staff_permission.MANAGE_PHARMACY_STOCK,
    staff_permission.PHARMACY_POS,
    staff_permission.PHARMACY_CASH,
    staff_permission.PHARMACY_INVENTORY,
  ],
  // Radiology: the technician runs the scanner; reports are drafted by
  // radiology staff and SIGNED only by a doctor linked to the center.
  [staff_role_type.RADIOLOGY_TECHNICIAN]: [
    staff_permission.MANAGE_IMAGING_ORDERS,
    staff_permission.PERFORM_IMAGING,
    staff_permission.MANAGE_QUEUE,
    staff_permission.VIEW_MEDICAL_RECORDS,
  ],
  [staff_role_type.RADIOLOGIST]: [
    staff_permission.MANAGE_IMAGING_ORDERS,
    staff_permission.PERFORM_IMAGING,
    staff_permission.REPORT_IMAGING,
    staff_permission.VIEW_MEDICAL_RECORDS,
    staff_permission.EDIT_MEDICAL_RECORDS,
  ],
  [staff_role_type.OTHER]: [],
};

/** Roles that may be promoted from generic USER/PATIENT when assigned as clinic staff. */
export const PROMOTABLE_STAFF_ROLES = new Set<string>(
  Object.values(staff_role_type),
);

export interface StaffPermissionSource {
  role: string;
  permissions?: staff_permission[];
  customRole?: { permissions?: staff_permission[] } | null;
}

/** Merges stored permissions, custom-role permissions, and built-in default role permissions. */
export function getEffectiveStaffPermissions(
  staff: StaffPermissionSource,
): staff_permission[] {
  const perms = new Set<staff_permission>();

  if (staff.permissions === null || staff.permissions === undefined) {
    // Legacy / never-set row → fall back to role defaults
    for (const p of DEFAULT_ROLE_PERMISSIONS[staff.role] ?? []) perms.add(p);
  } else {
    // staff.permissions is the full curated list, including possibly []
    for (const p of staff.permissions) perms.add(p);
  }

  // Always merge custom role permissions if they exist
  for (const p of staff.customRole?.permissions ?? []) perms.add(p);

  // Universal permissions are platform-level guarantees, always included
  for (const p of UNIVERSAL_STAFF_PERMISSIONS) perms.add(p);

  return Array.from(perms);
}

/**
 * Permissions split out of broader ones (one permission per menu item). A staff member
 * given the older, broader permission before the split keeps that access.
 */
export const PERMISSION_COVERED_BY: Partial<Record<staff_permission, staff_permission[]>> = {
  [staff_permission.MANAGE_DOCTORS]: [staff_permission.MANAGE_STAFF],
  [staff_permission.LAB_QUALITY]: [staff_permission.UPDATE_LAB_RESULTS, staff_permission.MANAGE_SETTINGS],
  [staff_permission.LAB_HOME_VISITS]: [staff_permission.MANAGE_LAB_ORDERS],
  [staff_permission.LAB_CATALOG]: [staff_permission.MANAGE_SETTINGS],
};

/** Does this set of effective permissions grant `required` (directly or via the broader one)? */
export function holdsPermission(effective: Iterable<string>, required: string): boolean {
  const set = effective instanceof Set ? (effective as Set<string>) : new Set(effective);
  if (set.has(required)) return true;
  return (PERMISSION_COVERED_BY[required as staff_permission] ?? []).some((p) => set.has(p));
}
