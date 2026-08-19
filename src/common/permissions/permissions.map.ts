import { role_type } from 'src/common/enum/all.enum';

/**
 * Fine-grained permissions for the clinic management system.
 */
export enum Permission {
  // Visits
  READ_VISITS = 'READ_VISITS',
  WRITE_VISITS = 'WRITE_VISITS',
  DELETE_VISITS = 'DELETE_VISITS',

  // Inpatient
  MANAGE_INPATIENT = 'MANAGE_INPATIENT',

  // Billing
  READ_BILLING = 'READ_BILLING',
  MANAGE_BILLING = 'MANAGE_BILLING',

  // Patients
  READ_PATIENTS = 'READ_PATIENTS',
  MANAGE_PATIENTS = 'MANAGE_PATIENTS',

  // Staff & Doctors
  MANAGE_STAFF = 'MANAGE_STAFF',
  MANAGE_DOCTORS = 'MANAGE_DOCTORS',

  // Subscriptions
  MANAGE_SUBSCRIPTIONS = 'MANAGE_SUBSCRIPTIONS',

  // Analytics
  VIEW_ANALYTICS = 'VIEW_ANALYTICS',

  // Settings
  MANAGE_SETTINGS = 'MANAGE_SETTINGS',
  MANAGE_BRANCHES = 'MANAGE_BRANCHES',

  // Queue
  MANAGE_QUEUE = 'MANAGE_QUEUE',

  // Appointments
  READ_APPOINTMENTS = 'READ_APPOINTMENTS',
  MANAGE_APPOINTMENTS = 'MANAGE_APPOINTMENTS',

  // Prescriptions & Medical Records
  READ_MEDICAL_RECORDS = 'READ_MEDICAL_RECORDS',
  WRITE_MEDICAL_RECORDS = 'WRITE_MEDICAL_RECORDS',
  WRITE_PRESCRIPTIONS = 'WRITE_PRESCRIPTIONS',

  // Stock
  MANAGE_STOCK = 'MANAGE_STOCK',
}

/**
 * Role → Permissions mapping.
 * Higher-privilege roles inherit all permissions of lower ones contextually.
 */
export const RolePermissions: Record<role_type, Permission[]> = {
  [role_type.SUPER_ADMIN]: Object.values(Permission),

  [role_type.ADMIN]: Object.values(Permission),

  [role_type.HOSPITAL_OWNER]: [
    Permission.READ_VISITS,
    Permission.WRITE_VISITS,
    Permission.DELETE_VISITS,
    Permission.MANAGE_INPATIENT,
    Permission.READ_BILLING,
    Permission.MANAGE_BILLING,
    Permission.READ_PATIENTS,
    Permission.MANAGE_PATIENTS,
    Permission.MANAGE_STAFF,
    Permission.MANAGE_DOCTORS,
    Permission.MANAGE_SUBSCRIPTIONS,
    Permission.VIEW_ANALYTICS,
    Permission.MANAGE_SETTINGS,
    Permission.MANAGE_BRANCHES,
    Permission.MANAGE_QUEUE,
    Permission.READ_APPOINTMENTS,
    Permission.MANAGE_APPOINTMENTS,
    Permission.READ_MEDICAL_RECORDS,
    Permission.WRITE_MEDICAL_RECORDS,
    Permission.WRITE_PRESCRIPTIONS,
    Permission.MANAGE_STOCK,
  ],

  [role_type.CLINIC_OWNER]: [
    Permission.READ_VISITS,
    Permission.WRITE_VISITS,
    Permission.DELETE_VISITS,
    Permission.MANAGE_INPATIENT,
    Permission.READ_BILLING,
    Permission.MANAGE_BILLING,
    Permission.READ_PATIENTS,
    Permission.MANAGE_PATIENTS,
    Permission.MANAGE_STAFF,
    Permission.MANAGE_DOCTORS,
    Permission.MANAGE_SUBSCRIPTIONS,
    Permission.VIEW_ANALYTICS,
    Permission.MANAGE_SETTINGS,
    Permission.MANAGE_BRANCHES,
    Permission.MANAGE_QUEUE,
    Permission.READ_APPOINTMENTS,
    Permission.MANAGE_APPOINTMENTS,
    Permission.READ_MEDICAL_RECORDS,
    Permission.WRITE_MEDICAL_RECORDS,
    Permission.WRITE_PRESCRIPTIONS,
    Permission.MANAGE_STOCK,
  ],

  [role_type.CLINIC_ADMIN]: [
    Permission.READ_VISITS,
    Permission.WRITE_VISITS,
    Permission.READ_BILLING,
    Permission.MANAGE_BILLING,
    Permission.READ_PATIENTS,
    Permission.MANAGE_PATIENTS,
    Permission.MANAGE_STAFF,
    Permission.VIEW_ANALYTICS,
    Permission.MANAGE_QUEUE,
    Permission.READ_APPOINTMENTS,
    Permission.MANAGE_APPOINTMENTS,
    Permission.READ_MEDICAL_RECORDS,
    Permission.MANAGE_STOCK,
  ],

  [role_type.DOCTOR]: [
    Permission.READ_VISITS,
    Permission.WRITE_VISITS,
    Permission.MANAGE_INPATIENT,
    Permission.READ_BILLING,
    Permission.READ_PATIENTS,
    Permission.MANAGE_PATIENTS,
    Permission.MANAGE_QUEUE,
    Permission.READ_APPOINTMENTS,
    Permission.MANAGE_APPOINTMENTS,
    Permission.READ_MEDICAL_RECORDS,
    Permission.WRITE_MEDICAL_RECORDS,
    Permission.WRITE_PRESCRIPTIONS,
  ],

  [role_type.NURSE]: [
    Permission.READ_VISITS,
    Permission.WRITE_VISITS,
    Permission.READ_PATIENTS,
    Permission.MANAGE_QUEUE,
    Permission.READ_APPOINTMENTS,
    Permission.READ_MEDICAL_RECORDS,
    Permission.WRITE_MEDICAL_RECORDS,
  ],

  [role_type.RECEPTIONIST]: [
    Permission.READ_PATIENTS,
    Permission.MANAGE_QUEUE,
    Permission.READ_APPOINTMENTS,
    Permission.MANAGE_APPOINTMENTS,
    Permission.READ_BILLING,
  ],

  [role_type.PHARMACIST]: [
    Permission.READ_PATIENTS,
    Permission.READ_BILLING,
    Permission.MANAGE_STOCK,
    Permission.WRITE_PRESCRIPTIONS,
  ],

  [role_type.PHARMACY_TECHNICIAN]: [
    Permission.READ_PATIENTS,
    Permission.MANAGE_STOCK,
    Permission.WRITE_PRESCRIPTIONS,
  ],

  [role_type.LAB_TECHNICIAN]: [
    Permission.READ_PATIENTS,
    Permission.READ_MEDICAL_RECORDS,
    Permission.WRITE_MEDICAL_RECORDS,
  ],

  [role_type.PATIENT]: [Permission.READ_APPOINTMENTS],

  [role_type.USER]: [],
  [role_type.OTHER]: [],

  [role_type.PHARMACY_OWNER]: [
    Permission.READ_PATIENTS,
    Permission.READ_BILLING,
    Permission.MANAGE_STOCK,
    Permission.WRITE_PRESCRIPTIONS,
    Permission.MANAGE_SETTINGS,
    Permission.MANAGE_STAFF,
  ],

  [role_type.LAB_OWNER]: [
    Permission.READ_PATIENTS,
    Permission.READ_MEDICAL_RECORDS,
    Permission.WRITE_MEDICAL_RECORDS,
    Permission.MANAGE_SETTINGS,
    Permission.MANAGE_STAFF,
    Permission.MANAGE_QUEUE,
  ],

  [role_type.RADIOLOGY_OWNER]: [
    Permission.READ_PATIENTS,
    Permission.READ_MEDICAL_RECORDS,
    Permission.WRITE_MEDICAL_RECORDS,
    Permission.MANAGE_SETTINGS,
    Permission.MANAGE_STAFF,
    Permission.MANAGE_QUEUE,
  ],

  [role_type.RADIOLOGIST]: [
    Permission.READ_PATIENTS,
    Permission.READ_MEDICAL_RECORDS,
    Permission.WRITE_MEDICAL_RECORDS,
    Permission.MANAGE_QUEUE,
  ],

  [role_type.RADIOLOGY_TECHNICIAN]: [
    Permission.READ_PATIENTS,
    Permission.READ_MEDICAL_RECORDS,
    Permission.WRITE_MEDICAL_RECORDS,
    Permission.MANAGE_QUEUE,
  ],
};
