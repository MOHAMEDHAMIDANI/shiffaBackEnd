export enum permission_type {
  READ,
  WRITE,
  READ_WRITE,
}
export enum DaysOfTheWeek {
  SUNDAY = 'SUNDAY',
  MONDAY = 'MONDAY',
  TUESDAY = 'TUESDAY',
  WEDNESDAY = 'WEDNESDAY',
  THURSDAY = 'THURSDAY',
  FRIDAY = 'FRIDAY',
  SATURDAY = 'SATURDAY',
}
export enum role_type {
  ADMIN = 'ADMIN',
  USER = 'USER',
  PATIENT = 'PATIENT',
  DOCTOR = 'DOCTOR',
  NURSE = 'NURSE',
  CLINIC_ADMIN = 'CLINIC_ADMIN',
  CLINIC_OWNER = 'CLINIC_OWNER',
  PHARMACIST = 'PHARMACIST',
  PHARMACY_TECHNICIAN = 'PHARMACY_TECHNICIAN', // Assists in dispensing medication
  LAB_TECHNICIAN = 'LAB_TECHNICIAN',
  RECEPTIONIST = 'RECEPTIONIST',
  SUPER_ADMIN = 'SUPER_ADMIN',
  PHARMACY_OWNER = 'PHARMACY_OWNER',
  LAB_OWNER = 'LAB_OWNER',
  // ── Radiology ───────────────────────────────────────────────────────
  RADIOLOGY_OWNER = 'RADIOLOGY_OWNER', // Manages a standalone imaging center
  RADIOLOGIST = 'RADIOLOGIST', // Reads scans and writes reports
  RADIOLOGY_TECHNICIAN = 'RADIOLOGY_TECHNICIAN', // Operates the MRI/CT machine
  // ── Hospital ────────────────────────────────────────────────────────
  HOSPITAL_OWNER = 'HOSPITAL_OWNER',
  OTHER = 'OTHER',
}

export const ALL_CLINIC_ROLES = [
  role_type.CLINIC_OWNER,
  role_type.PHARMACY_OWNER,
  role_type.LAB_OWNER,
  role_type.RADIOLOGY_OWNER,
  role_type.HOSPITAL_OWNER,
  role_type.CLINIC_ADMIN,
  role_type.NURSE,
  role_type.RECEPTIONIST,
  role_type.PHARMACIST,
  role_type.PHARMACY_TECHNICIAN,
  role_type.LAB_TECHNICIAN,
  role_type.RADIOLOGIST,
  role_type.RADIOLOGY_TECHNICIAN,
  role_type.OTHER,
];

/**
 * The type of business/facility. All facilities share the same ClinicEntity,
 * but this field controls which features, menus, and staff roles are available.
 */
export enum FacilityType {
  CLINIC = 'CLINIC',
  PHARMACY = 'PHARMACY',
  LABORATORY = 'LABORATORY',
  RADIOLOGY = 'RADIOLOGY',
  HOSPITAL = 'HOSPITAL',
}

/**
 * Maps an owner-level role to the FacilityType they should create.
 * Used during facility creation to auto-infer the type from the user's role.
 */
export const ROLE_TO_FACILITY_TYPE: Partial<Record<role_type, FacilityType>> = {
  [role_type.CLINIC_OWNER]: FacilityType.CLINIC,
  [role_type.PHARMACY_OWNER]: FacilityType.PHARMACY,
  [role_type.LAB_OWNER]: FacilityType.LABORATORY,
  [role_type.RADIOLOGY_OWNER]: FacilityType.RADIOLOGY,
  [role_type.HOSPITAL_OWNER]: FacilityType.HOSPITAL,
};

export enum gender_type {
  MALE = 'MALE',
  FEMALE = 'FEMALE',
  OTHER = 'OTHER',
}

export enum appointment_status {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  CHECKED_IN = 'CHECKED_IN',
  CHECKED_OUT = 'CHECKED_OUT',
  PAID = 'PAID',
  UNPAID = 'UNPAID',
  PAID_PARTIALLY = 'PAID_PARTIALLY',
  UNPAID_PARTIALLY = 'UNPAID_PARTIALLY',
  BOOKED = 'BOOKED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  NO_SHOW = 'NO_SHOW',
  RESCHEDULED = 'RESCHEDULED',
  NEEDS_RESCHEDULING = 'NEEDS_RESCHEDULING',
  AVAILABLE = 'AVAILABLE',
}

export enum prescription_status {
  DRAFT = 'DRAFT',
  FINALIZED = 'FINALIZED',
  ACTIVE = 'ACTIVE',
  FILLED = 'FILLED',
  PARTIALLY_FILLED = 'PARTIALLY_FILLED',
  CANCELLED = 'CANCELLED',
  EXPIRED = 'EXPIRED',
  REFILLED = 'REFILLED',
  REVOKED = 'REVOKED',
}

export enum stock_status {
  IN_STOCK = 'IN_STOCK',
  LOW_STOCK = 'LOW_STOCK',
  OUT_OF_STOCK = 'OUT_OF_STOCK',
  EXPIRED = 'EXPIRED',
  DISCONTINUED = 'DISCONTINUED',
}

export enum stock_item_type {
  SUPPLY = 'SUPPLY',
  MEDICATION = 'MEDICATION',
}

export enum stock_movement_type {
  RESTOCK = 'RESTOCK',
  WITHDRAW = 'WITHDRAW',
  RETURN = 'RETURN',
  ADJUSTMENT = 'ADJUSTMENT',
}

export enum clinic_type {
  GENERAL = 'GENERAL',
  SPECIALIZED = 'SPECIALIZED',
  DENTAL = 'DENTAL',
  PEDIATRIC = 'PEDIATRIC',
  CARDIOLOGY = 'CARDIOLOGY',
  ORTHOPEDIC = 'ORTHOPEDIC',
  DERMATOLOGY = 'DERMATOLOGY',
  OPHTHALMOLOGY = 'OPHTHALMOLOGY',
}

export enum CategoryType {
  GENERAL = 'GENERAL',
  MEDICATION = 'MEDICATION',
  EQUIPMENT = 'EQUIPMENT',
  SUPPLIES = 'SUPPLIES',
  DOCUMENTS = 'DOCUMENTS',
}

export enum chat_sender_type {
  USER = 'USER',
  DOCTOR = 'DOCTOR',
  CLINIC = 'CLINIC',
  SYSTEM = 'SYSTEM',
}

export enum uploader_type {
  USER = 'USER',
  PATIENT = 'PATIENT',
  DOCTOR = 'DOCTOR',
  CLINIC = 'CLINIC',
  LAB = 'LAB',
  SYSTEM = 'SYSTEM',
}

export enum permission_type {
  VIEW = 'VIEW',
  EDIT = 'EDIT',
  DELETE = 'DELETE',
  SHARE = 'SHARE',
  DOWNLOAD = 'DOWNLOAD',
}

export enum security_level {
  PUBLIC = 'PUBLIC',
  PRIVATE = 'PRIVATE',
  CONFIDENTIAL = 'CONFIDENTIAL',
  RESTRICTED = 'RESTRICTED',
}

export enum document_status {
  DRAFT = 'DRAFT',
  PENDING_REVIEW = 'PENDING_REVIEW',
  APPROVED = 'APPROVED',
  FINALIZED = 'FINALIZED',
  ARCHIVED = 'ARCHIVED',
}

export enum leave_type {
  SICK = 'SICK',
  VACATION = 'VACATION',
  PERSONAL = 'PERSONAL',
  EMERGENCY = 'EMERGENCY',
  CONFERENCE = 'CONFERENCE',
}

export enum leave_request_status {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export enum frequency_type {
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
  MONTHLY = 'MONTHLY',
  YEARLY = 'YEARLY',
}

export enum payment_status {
  PENDING = 'PENDING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
  REFUNDED = 'REFUNDED',
  PARTIALLY_REFUNDED = 'PARTIALLY_REFUNDED',
}

export enum notification_priority {
  LOW = 'LOW',
  NORMAL = 'NORMAL',
  HIGH = 'HIGH',
  URGENT = 'URGENT',
}

export enum insurance_status {
  ACTIVE = 'ACTIVE',
  EXPIRED = 'EXPIRED',
  SUSPENDED = 'SUSPENDED',
  PENDING_VERIFICATION = 'PENDING_VERIFICATION',
}

export enum medical_specialty {
  // ─── PRIMARY / GENERAL ─────────────────────────
  GENERAL_MEDICINE = 'GENERAL_MEDICINE',
  INTERNAL_MEDICINE = 'INTERNAL_MEDICINE',
  EMERGENCY = 'EMERGENCY',

  // ─── SURGICAL ──────────────────────────────────
  GENERAL_SURGERY = 'GENERAL_SURGERY',
  ORTHOPEDICS = 'ORTHOPEDICS',
  NEUROSURGERY = 'NEUROSURGERY',
  CARDIAC_SURGERY = 'CARDIAC_SURGERY',
  PLASTIC_SURGERY = 'PLASTIC_SURGERY',
  UROLOGY = 'UROLOGY',
  THORACIC_SURGERY = 'THORACIC_SURGERY',

  // ─── MEDICAL ───────────────────────────────────
  CARDIOLOGY = 'CARDIOLOGY',
  NEUROLOGY = 'NEUROLOGY',
  GASTROENTEROLOGY = 'GASTROENTEROLOGY',
  PULMONOLOGY = 'PULMONOLOGY',
  PNEUMOLOGY = 'PNEUMOLOGY', // alias kept for backward compat
  ENDOCRINOLOGY = 'ENDOCRINOLOGY',
  RHEUMATOLOGY = 'RHEUMATOLOGY',
  NEPHROLOGY = 'NEPHROLOGY',
  HEMATOLOGY = 'HEMATOLOGY',
  INFECTIOUS_DISEASE = 'INFECTIOUS_DISEASE',
  ONCOLOGY = 'ONCOLOGY',

  // ─── SPECIALIZED ───────────────────────────────
  DENTAL = 'DENTAL',
  OPHTHALMOLOGY = 'OPHTHALMOLOGY',
  DERMATOLOGY = 'DERMATOLOGY',
  ORL = 'ORL',
  PSYCHIATRY = 'PSYCHIATRY',

  // ─── WOMEN & CHILDREN ──────────────────────────
  GYNECOLOGY = 'GYNECOLOGY',
  PEDIATRICS = 'PEDIATRICS',

  // ─── ALLIED / PARA ────────────────────────────
  RADIOLOGY = 'RADIOLOGY',
  ANESTHESIOLOGY = 'ANESTHESIOLOGY',
  PHYSICAL_MEDICINE = 'PHYSICAL_MEDICINE',
  PATHOLOGY = 'PATHOLOGY',
}

export enum clinic_member_source {
  APPOINTMENT = 'APPOINTMENT',
  CHAT_MESSAGE = 'CHAT_MESSAGE',
  NOTE = 'NOTE',
  PRESCRIPTION = 'PRESCRIPTION',
  MEDICAL_DOCUMENT = 'MEDICAL_DOCUMENT',
  OTHER = 'OTHER',
}

export enum prescription_type {
  SIMPLE = 'SIMPLE',
  BIZONE = 'BIZONE',
}

// ==================== Queue System Enums ====================

export enum queue_session_status {
  OPEN = 'OPEN',
  PAUSED = 'PAUSED',
  CLOSED = 'CLOSED',
}

export enum queue_ticket_status {
  WAITING = 'WAITING',
  CALLED = 'CALLED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  SKIPPED = 'SKIPPED',
  NO_SHOW = 'NO_SHOW',
  ON_HOLD = 'ON_HOLD',
  CANCELLED = 'CANCELLED',
  TRANSFERRED = 'TRANSFERRED',
}

export enum queue_entry_type {
  WALK_IN = 'WALK_IN',
  APPOINTMENT = 'APPOINTMENT',
  ONLINE_REMOTE = 'ONLINE_REMOTE',
}

export enum queue_hold_behavior {
  KEEP_POSITION = 'KEEP_POSITION',
  GO_TO_END = 'GO_TO_END',
  NEW_TICKET = 'NEW_TICKET',
}

export enum queue_dispatch_mode {
  MANUAL = 'MANUAL',
  ROUND_ROBIN = 'ROUND_ROBIN',
  LEAST_BUSY = 'LEAST_BUSY',
}

export enum dosage_form {
  COMP = 'COMP',
  COMP_SEC = 'COMP_SEC',
  COMP_EFFER = 'COMP_EFFER',
  COMP_PELL = 'COMP_PELL',
  GELULE = 'GELULE',
  SIROP = 'SIROP',
  SOL_INJ = 'SOL_INJ',
  SOL_BUV = 'SOL_BUV',
  POMMADE = 'POMMADE',
  CREME = 'CREME',
  GEL = 'GEL',
  SUPPO = 'SUPPO',
  COLLYRE = 'COLLYRE',
  SACHET = 'SACHET',
  GOUTTES = 'GOUTTES',
  SPRAY = 'SPRAY',
  PATCH = 'PATCH',
  AMPOULE = 'AMPOULE',
  OVULE = 'OVULE',
  POUDRE = 'POUDRE',
  INHALATEUR = 'INHALATEUR',
}
export enum quantity_unit {
  BOITE = 'boite',
  FLACON = 'flacon',
  AMPOULE = 'ampoule',
  SACHET = 'sachet',
  TUBE = 'tube',
  COMPRIME = 'comprime',
  GELULE = 'gelule',
  SUPPOSITOIRE = 'suppositoire',
  UNITE = 'unite',
}
export enum blood_type {
  A_POSITIVE = 'A+',
  A_NEGATIVE = 'A-',
  B_POSITIVE = 'B+',
  B_NEGATIVE = 'B-',
  AB_POSITIVE = 'AB+',
  AB_NEGATIVE = 'AB-',
  O_POSITIVE = 'O+',
  O_NEGATIVE = 'O-',
}
export enum ConversationType {
  CLINIC_STAFF = 'CLINIC_STAFF', // Permanent clinic staff chat
  BRANCH_STAFF = 'BRANCH_STAFF', // Permanent branch staff chat
  PATIENT_DOCTOR = 'PATIENT_DOCTOR', // One-on-one patient-doctor chat
  CLINIC_DOCTOR = 'CLINIC_DOCTOR', // One-on-one clinic manager-doctor chat
  CLINIC_PATIENT = 'CLINIC_PATIENT', // One-on-one clinic-patient chat
  APPOINTMENT = 'APPOINTMENT', // Chat linked to appointment
  PHARMACY_DOCTOR = 'PHARMACY_DOCTOR', // Pharmacist ↔ prescriber about a prescription
  PHARMACY_PATIENT = 'PHARMACY_PATIENT', // Pharmacy ↔ patient (requests, delivery)
  DOCTOR_DOCTOR = 'DOCTOR_DOCTOR', // Doctor ↔ doctor (coworkers, Shiffa network, referrals)
  STAFF_DIRECT = 'STAFF_DIRECT', // 1:1 clinic manager ↔ staff member
  SUPPORT = 'SUPPORT', // Facility ↔ Shiffa team (platform admins), one per facility
}
export enum ParticipantType {
  PATIENT = 'PATIENT',
  DOCTOR = 'DOCTOR',
  ADMIN = 'ADMIN',
  NURSE = 'NURSE',
  CLINIC_MANAGER = 'CLINIC_MANAGER',
  BRANCH_MANAGER = 'BRANCH_MANAGER',
}

export enum ParticipantRole {
  OWNER = 'OWNER', // Created the conversation
  ADMIN = 'ADMIN', // Can manage members
  MEMBER = 'MEMBER', // Regular participant
}
export enum MessageType {
  TEXT = 'TEXT',
  VOICE = 'VOICE',
  FILE = 'FILE',
  IMAGE = 'IMAGE',
  VIDEO = 'VIDEO',
  DOCUMENT = 'DOCUMENT',
  SYSTEM = 'SYSTEM',
}
export enum SubscriptionPlan {
  MANAGEMENT = 'MANAGEMENT',
  STANDARD = 'STANDARD', // Management + online appointments, displayed in search
  PREMIUM = 'PREMIUM', // All features, promoted everywhere
}
export enum notification_type {
  SYSTEM,
  APPOINTMENT,
  DOCUMENT,
  CHAT,
}

export enum notification_category {
  // Appointment Related
  APPOINTMENT_REMINDER = 'APPOINTMENT_REMINDER', // Upcoming appointment reminder
  APPOINTMENT_CONFIRMED = 'APPOINTMENT_CONFIRMED', // When appointment is confirmed
  APPOINTMENT_CANCELLED = 'APPOINTMENT_CANCELLED', // When appointment is cancelled
  APPOINTMENT_RESCHEDULED = 'APPOINTMENT_RESCHEDULED', // When appointment is rescheduled
  APPOINTMENT_CHECK_IN = 'APPOINTMENT_CHECK_IN', // When patient checks in
  APPOINTMENT_DOCTOR_READY = 'APPOINTMENT_DOCTOR_READY', // When doctor is ready to see patient

  // Chat & Communication
  NEW_MESSAGE = 'NEW_MESSAGE', // New chat message received
  NEW_GROUP_MESSAGE = 'NEW_GROUP_MESSAGE', // New message in group chat
  VIDEO_CALL_STARTED = 'VIDEO_CALL_STARTED', // Video consultation started
  VIDEO_CALL_REMINDER = 'VIDEO_CALL_REMINDER', // Upcoming video call reminder

  // Medical Records & Documents
  PRESCRIPTION_READY = 'PRESCRIPTION_READY', // New prescription is ready
  PRESCRIPTION_UPDATED = 'PRESCRIPTION_UPDATED', // Prescription was modified
  LAB_RESULTS_READY = 'LAB_RESULTS_READY', // Lab test results are available
  MEDICAL_RECORD_UPDATED = 'MEDICAL_RECORD_UPDATED', // Updates to medical records
  DOCUMENT_SHARED = 'DOCUMENT_SHARED', // Medical document shared

  // Administrative
  PAYMENT_RECEIVED = 'PAYMENT_RECEIVED', // Payment confirmation
  PAYMENT_DUE = 'PAYMENT_DUE', // Payment reminder
  INSURANCE_EXPIRING = 'INSURANCE_EXPIRING', // Insurance about to expire
  REGISTRATION_COMPLETE = 'REGISTRATION_COMPLETE', // Account registration completed
  PROFILE_UPDATED = 'PROFILE_UPDATED', // Profile information updated

  // Doctor Specific
  LEAVE_REQUEST_STATUS = 'LEAVE_REQUEST_STATUS', // Leave request approved/rejected
  NEW_PATIENT_ASSIGNED = 'NEW_PATIENT_ASSIGNED', // New patient assigned to doctor
  SCHEDULE_CHANGED = 'SCHEDULE_CHANGED', // Doctor's schedule was modified

  // Clinic Related
  CLINIC_ANNOUNCEMENT = 'CLINIC_ANNOUNCEMENT', // General clinic announcements
  STOCK_ALERT = 'STOCK_ALERT', // Low stock or inventory alerts
  MAINTENANCE_ALERT = 'MAINTENANCE_ALERT', // System maintenance notifications

  // System & Security
  SYSTEM_UPDATE = 'SYSTEM_UPDATE', // System updates or changes
  SECURITY_ALERT = 'SECURITY_ALERT', // Security related notifications
  LOGIN_ALERT = 'LOGIN_ALERT', // New device login
  PASSWORD_CHANGED = 'PASSWORD_CHANGED', // Password was changed

  // General
  GENERAL_ALERT = 'GENERAL_ALERT', // Other general notifications

  // Queue System
  QUEUE_TURN_APPROACHING = 'QUEUE_TURN_APPROACHING', // Patient is next in queue
  QUEUE_CALLED = 'QUEUE_CALLED', // Patient has been called
  QUEUE_POSITION_UPDATE = 'QUEUE_POSITION_UPDATE', // Queue position changed
  QUEUE_TICKET_CANCELLED = 'QUEUE_TICKET_CANCELLED', // Queue ticket was cancelled
  QUEUE_SESSION_OPENED = 'QUEUE_SESSION_OPENED', // Doctor's queue is open
  QUEUE_SESSION_PAUSED = 'QUEUE_SESSION_PAUSED', // Doctor's queue is paused
  QUEUE_SESSION_CLOSED = 'QUEUE_SESSION_CLOSED', // Doctor's queue is closed
  QUEUE_IN_PROGRESS = 'QUEUE_IN_PROGRESS', // Patient is in queue

  // Billing
  INVOICE_GENERATED = 'INVOICE_GENERATED', // New invoice created
  INVOICE_FINALIZED = 'INVOICE_FINALIZED', // Invoice finalized
  PAYMENT_CONFIRMED = 'PAYMENT_CONFIRMED', // Payment recorded

  // Inpatient
  ADMISSION_CONFIRMED = 'ADMISSION_CONFIRMED', // Patient admitted
  DISCHARGE_READY = 'DISCHARGE_READY', // Patient ready for discharge

  // Subscription
  SUBSCRIPTION_EXPIRY_WARNING = 'SUBSCRIPTION_EXPIRY_WARNING', // Expires in 7 days
  SUBSCRIPTION_EXPIRED = 'SUBSCRIPTION_EXPIRED', // Subscription expired
  SUBSCRIPTION_RENEWED = 'SUBSCRIPTION_RENEWED', // Subscription renewed

  // Community Requests
  COMMUNITY_REQUEST_NEARBY = 'COMMUNITY_REQUEST_NEARBY',
  COMMUNITY_REQUEST_RESPONSE = 'COMMUNITY_REQUEST_RESPONSE',

  // Calendar Events
  CALENDAR_EVENT_REMINDER = 'CALENDAR_EVENT_REMINDER',

  // Ancillary Orders
  ORDER_SUBMITTED = 'ORDER_SUBMITTED', // New order sent to department/patient
  ORDER_RECEIVED = 'ORDER_RECEIVED', // Department acknowledged the order
  ORDER_IN_PROGRESS = 'ORDER_IN_PROGRESS', // Department started processing
  ORDER_RESULT_READY = 'ORDER_RESULT_READY', // Result uploaded, doctor should review
  ORDER_CRITICAL_FINDING = 'ORDER_CRITICAL_FINDING', // URGENT: critical result flagged
  ORDER_REJECTED = 'ORDER_REJECTED', // Department rejected the order
  ORDER_CANCELLED = 'ORDER_CANCELLED', // Order was cancelled
  PATIENT_UPLOAD_REQUESTED = 'PATIENT_UPLOAD_REQUESTED', // Doctor asked patient to upload a document
  PATIENT_UPLOAD_COMPLETED = 'PATIENT_UPLOAD_COMPLETED', // Patient uploaded the requested document
}

// ==================== Notification System Enums ====================

export enum NotificationChannel {
  IN_APP = 'IN_APP',
  EMAIL = 'EMAIL',
  SMS = 'SMS',
}

export enum NotificationStatus {
  PENDING = 'PENDING',
  SENT = 'SENT',
  DELIVERED = 'DELIVERED',
  FAILED = 'FAILED',
  SKIPPED = 'SKIPPED',
}

// ==================== Clinic Staff Enums ====================

export enum staff_role_type {
  CLINIC_ADMIN = 'CLINIC_ADMIN',
  NURSE = 'NURSE',
  RECEPTIONIST = 'RECEPTIONIST',
  LAB_TECHNICIAN = 'LAB_TECHNICIAN',
  PHARMACIST = 'PHARMACIST',
  PHARMACY_TECHNICIAN = 'PHARMACY_TECHNICIAN',
  RADIOLOGIST = 'RADIOLOGIST',
  RADIOLOGY_TECHNICIAN = 'RADIOLOGY_TECHNICIAN',
  OTHER = 'OTHER',
}

export enum staff_permission {
  MANAGE_STAFF = 'MANAGE_STAFF',
  MANAGE_SETTINGS = 'MANAGE_SETTINGS',
  MANAGE_QUEUE = 'MANAGE_QUEUE',
  MANAGE_APPOINTMENTS = 'MANAGE_APPOINTMENTS',
  VIEW_MEDICAL_RECORDS = 'VIEW_MEDICAL_RECORDS',
  EDIT_MEDICAL_RECORDS = 'EDIT_MEDICAL_RECORDS',
  MANAGE_BILLING = 'MANAGE_BILLING',
  MANAGE_STOCK = 'MANAGE_STOCK',
  MANAGE_SCHEDULES = 'MANAGE_SCHEDULES',
  MANAGE_INPATIENT = 'MANAGE_INPATIENT',
  USE_CHAT = 'USE_CHAT',
  // Specialized Permissions
  MANAGE_LAB_ORDERS = 'MANAGE_LAB_ORDERS',
  UPDATE_LAB_RESULTS = 'UPDATE_LAB_RESULTS',
  MANAGE_PRESCRIPTIONS = 'MANAGE_PRESCRIPTIONS',
  DISPENSE_MEDICATION = 'DISPENSE_MEDICATION',
  MANAGE_PHARMACY_STOCK = 'MANAGE_PHARMACY_STOCK',
  MANAGE_IMAGING_ORDERS = 'MANAGE_IMAGING_ORDERS', // radiology front desk: requests, booking, check-in
  UPLOAD_IMAGING_RESULTS = 'UPLOAD_IMAGING_RESULTS', // legacy, treated as PERFORM_IMAGING
  // Radiology (RIS v2)
  PERFORM_IMAGING = 'PERFORM_IMAGING', // technician: run exams, attach/upload images
  REPORT_IMAGING = 'REPORT_IMAGING', // draft reports (signing is reserved to doctors)
  MANAGE_DICOM_AGENT = 'MANAGE_DICOM_AGENT', // control the facility's imaging gateway
  VIEW_ANALYTICS = 'VIEW_ANALYTICS', // see the facility's statistics (owners/managers always can)
  // Pharmacy module (XpertPharm plan, step 01)
  PHARMACY_POS = 'PHARMACY_POS',
  PHARMACY_CASH = 'PHARMACY_CASH',
  PHARMACY_PURCHASING = 'PHARMACY_PURCHASING',
  PHARMACY_PRICING = 'PHARMACY_PRICING',
  PHARMACY_CHIFA = 'PHARMACY_CHIFA',
  PHARMACY_CREDITS = 'PHARMACY_CREDITS',
  PHARMACY_INVENTORY = 'PHARMACY_INVENTORY',
  PHARMACY_REPORTS = 'PHARMACY_REPORTS',
  PHARMACY_IMPORT = 'PHARMACY_IMPORT',
  // One permission per facility menu item (2026-12 "permissions = menu")
  MANAGE_DOCTORS = 'MANAGE_DOCTORS', // doctors / radiologists / biologists pages, invite & link doctors
  LAB_QUALITY = 'LAB_QUALITY', // lab quality control + instruments (analyzers)
  LAB_HOME_VISITS = 'LAB_HOME_VISITS', // home sampling visits
  LAB_CATALOG = 'LAB_CATALOG', // lab test catalogue and prices
}

export enum staff_status {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  SUSPENDED = 'SUSPENDED',
  ON_LEAVE = 'ON_LEAVE',
}

export enum employment_type {
  FULL_TIME = 'FULL_TIME',
  PART_TIME = 'PART_TIME',
  CONTRACT = 'CONTRACT',
  INTERN = 'INTERN',
}

// ==================== Clinic Mode ====================

export enum ClinicMode {
  FULL = 'FULL',
  SOLO = 'SOLO',
}

// ==================== Visit System ====================

export enum visit_type {
  WALK_IN = 'WALK_IN',
  SCHEDULED = 'SCHEDULED',
  FOLLOW_UP = 'FOLLOW_UP',
  EMERGENCY = 'EMERGENCY',
  TELECONSULT = 'TELECONSULT',
}

export enum visit_status {
  DRAFT = 'DRAFT',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum inpatient_status {
  ADMITTED = 'ADMITTED',
  UNDER_TREATMENT = 'UNDER_TREATMENT',
  DISCHARGED = 'DISCHARGED',
  TRANSFERRED = 'TRANSFERRED',
}

// ==================== Billing ====================

export enum TaxType {
  VAT = 'VAT',
  GST = 'GST',
  SALES_TAX = 'SALES_TAX',
  EXEMPT = 'EXEMPT',
}

export enum refund_status {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  COMPLETED = 'COMPLETED',
  REJECTED = 'REJECTED',
}

export enum invoice_status {
  DRAFT = 'DRAFT',
  FINALIZED = 'FINALIZED',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
  CANCELLED = 'CANCELLED',
  OVERDUE = 'OVERDUE',
  REFUNDED = 'REFUNDED',
}

export enum payment_method {
  CASH = 'CASH',
  CARD = 'CARD',
  BANK_TRANSFER = 'BANK_TRANSFER',
  MOBILE_PAYMENT = 'MOBILE_PAYMENT',
  INSURANCE = 'INSURANCE',
  CORPORATE = 'CORPORATE',
  OTHER = 'OTHER',
}

// ==================== Subscription ====================

export enum SubscriptionStatus {
  ACTIVE = 'ACTIVE',
  GRACE = 'GRACE',
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
  TRIAL = 'TRIAL',
}

export enum SubscriptionPlanTier {
  SOLO = 'SOLO',
  CLINIC = 'CLINIC',
  PHARMACY = 'PHARMACY',
  LABORATORY = 'LABORATORY',
  RADIOLOGY = 'RADIOLOGY',
  HOSPITAL = 'HOSPITAL',
}

export enum job_execution_status {
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
  RUNNING = 'RUNNING',
}

// ==================== Onboarding ====================

export enum OnboardingTrack {
  OWNER = 'OWNER',
  DOCTOR = 'DOCTOR',
  STAFF = 'STAFF',
  SOLO = 'SOLO',
}

// ==================== Hospital Hierarchy ====================

export enum department_type {
  GENERAL = 'GENERAL',
  RADIOLOGY = 'RADIOLOGY',
  ONCOLOGY = 'ONCOLOGY',
  EMERGENCY = 'EMERGENCY',
  CARDIOLOGY = 'CARDIOLOGY',
  NEUROLOGY = 'NEUROLOGY',
  ORTHOPEDICS = 'ORTHOPEDICS',
  PEDIATRICS = 'PEDIATRICS',
  SURGERY = 'SURGERY',
  ICU = 'ICU',
  MATERNITY = 'MATERNITY',
  DERMATOLOGY = 'DERMATOLOGY',
  OPHTHALMOLOGY = 'OPHTHALMOLOGY',
  PSYCHIATRY = 'PSYCHIATRY',
  LABORATORY = 'LABORATORY',
  PHARMACY = 'PHARMACY',
  OTHER = 'OTHER',
}

export enum room_type {
  STANDARD = 'STANDARD',
  PRIVATE = 'PRIVATE',
  ICU = 'ICU',
  OPERATING = 'OPERATING',
  EXAMINATION = 'EXAMINATION',
  ISOLATION = 'ISOLATION',
  NICU = 'NICU',
  OTHER = 'OTHER',
}

export enum bed_type {
  STANDARD = 'STANDARD',
  ELECTRIC = 'ELECTRIC',
  ICU = 'ICU',
  PEDIATRIC = 'PEDIATRIC',
  BARIATRIC = 'BARIATRIC',
  VENTILATOR = 'VENTILATOR',
  OTHER = 'OTHER',
}

export enum bed_status {
  AVAILABLE = 'AVAILABLE',
  OCCUPIED = 'OCCUPIED',
  CLEANING = 'CLEANING',
  MAINTENANCE = 'MAINTENANCE',
  RESERVED = 'RESERVED',
}

// ==================== Service Requests ====================

export enum service_request_type {
  MEDICATION = 'MEDICATION',
  INJECTION = 'INJECTION',
  VITALS = 'VITALS',
  CLEANING = 'CLEANING',
  TRANSPORT = 'TRANSPORT',
  LAB = 'LAB',
  LAB_SAMPLE = 'LAB_SAMPLE',
  WOUND_CARE = 'WOUND_CARE',
  DIET = 'DIET',
  CUSTOM = 'CUSTOM',
  OTHER = 'OTHER',
}

export enum service_request_priority {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  EMERGENCY = 'EMERGENCY',
}

export enum service_request_status {
  PENDING = 'PENDING',
  ASSIGNED = 'ASSIGNED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  ESCALATED = 'ESCALATED',
  OVERDUE = 'OVERDUE',
}

// ==================== Lab Requests ====================

export enum lab_request_status {
  PENDING = 'PENDING',
  ACCEPTED = 'ACCEPTED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export enum lab_request_urgency {
  ROUTINE = 'ROUTINE',
  URGENT = 'URGENT',
  STAT = 'STAT',
}

// ==================== Pharmacy Dispensing ====================

export enum dispensing_status {
  NOT_DISPENSED = 'NOT_DISPENSED',
  PARTIALLY_DISPENSED = 'PARTIALLY_DISPENSED',
  DISPENSED = 'DISPENSED',
}

// ==================== Service Request Occurrences ====================

export enum occurrence_status {
  PENDING = 'PENDING',
  COMPLETED = 'COMPLETED',
  OVERDUE = 'OVERDUE',
  CANCELLED = 'CANCELLED',
  SKIPPED = 'SKIPPED',
}

// ==================== Community Requests ====================

export enum community_request_category {
  BLOOD_DONATION = 'BLOOD_DONATION',
  MEDICINE_GIVEAWAY = 'MEDICINE_GIVEAWAY',
  RARE_MEDICINE_SEARCH = 'RARE_MEDICINE_SEARCH',
  EQUIPMENT_LENDING = 'EQUIPMENT_LENDING',
  CAREGIVER_HELP = 'CAREGIVER_HELP',
  MEDICAL_TRANSPORT = 'MEDICAL_TRANSPORT',
  EXPIRING_MEDICINE = 'EXPIRING_MEDICINE',
  ORGAN_PLASMA = 'ORGAN_PLASMA',
}

export enum community_request_urgency {
  NORMAL = 'NORMAL',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL',
}

export enum community_request_status {
  ACTIVE = 'ACTIVE',
  FULFILLED = 'FULFILLED',
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
  MODERATION = 'MODERATION',
}

// ==================== Ancillary Orders ====================

export enum ancillary_order_type {
  LAB = 'LAB',
  RADIOLOGY = 'RADIOLOGY',
  PHARMACY = 'PHARMACY',
  PHYSIO = 'PHYSIO',
  NUTRITION = 'NUTRITION',
  PATIENT_DOCUMENT_REQUEST = 'PATIENT_DOCUMENT_REQUEST',
  OTHER = 'OTHER',
}

export enum ancillary_order_status {
  DRAFT = 'DRAFT',
  SCHEDULED = 'SCHEDULED',
  SUBMITTED = 'SUBMITTED',
  RECEIVED = 'RECEIVED',
  IN_PROGRESS = 'IN_PROGRESS',
  RESULT_READY = 'RESULT_READY',
  COMPLETED = 'COMPLETED',
  REJECTED = 'REJECTED',
  CANCELLED = 'CANCELLED',
}

export enum order_priority {
  ROUTINE = 'ROUTINE',
  URGENT = 'URGENT',
  STAT = 'STAT',
  EMERGENCY = 'EMERGENCY',
}

export enum radiology_modality {
  XRAY = 'XRAY',
  CT = 'CT',
  MRI = 'MRI',
  ULTRASOUND = 'ULTRASOUND',
  MAMMOGRAPHY = 'MAMMOGRAPHY',
  PET = 'PET',
  NUCLEAR = 'NUCLEAR',
  FLUOROSCOPY = 'FLUOROSCOPY',
  DEXA = 'DEXA',
  OTHER = 'OTHER',
}

export enum radiology_report_status {
  DRAFT = 'DRAFT',
  PRELIMINARY = 'PRELIMINARY',
  FINAL = 'FINAL',
  ADDENDUM = 'ADDENDUM',
}

export enum destination_mode {
  INTERNAL = 'INTERNAL',
  EXTERNAL = 'EXTERNAL',
  PATIENT = 'PATIENT',
  SHIFFA_RADIOLOGY = 'SHIFFA_RADIOLOGY',
  /** Lab order sent to a partner Shiffa laboratory. */
  SHIFFA_LAB = 'SHIFFA_LAB',
  PAPER_REFERRAL = 'PAPER_REFERRAL',
}

export enum mwl_sync_status {
  PENDING = 'PENDING', // entry must be created on the scanner worklist
  SYNCED = 'SYNCED', // entry exists in the gateway's Orthanc
  FAILED = 'FAILED', // last push failed; retried by the agent
  REMOVE_PENDING = 'REMOVE_PENDING', // order cancelled/finished, entry must be deleted
  REMOVED = 'REMOVED',
}

export enum dicom_agent_command_type {
  PAUSE = 'PAUSE',
  RESUME = 'RESUME',
  RESTART = 'RESTART',
  RESYNC_WORKLIST = 'RESYNC_WORKLIST',
  UPDATE = 'UPDATE',
  ROTATE_SECRET = 'ROTATE_SECRET',
  ECHO_TEST = 'ECHO_TEST',
  UPLOAD_LOGS = 'UPLOAD_LOGS',
}

export enum dicom_agent_command_status {
  PENDING = 'PENDING',
  SENT = 'SENT',
  DONE = 'DONE',
  FAILED = 'FAILED',
  EXPIRED = 'EXPIRED',
}

/**
 * Maps a FacilityType to the default SubscriptionPlanTier that should be
 * assigned when a new facility of that type is created.
 * Clinics/Hospitals → SOLO (doctor-centric), others → PHARMACY/LAB/RADIOLOGY tiers.
 */
export const FACILITY_TO_DEFAULT_PLAN_TIER: Record<
  FacilityType,
  SubscriptionPlanTier
> = {
  [FacilityType.CLINIC]: SubscriptionPlanTier.SOLO,
  [FacilityType.HOSPITAL]: SubscriptionPlanTier.HOSPITAL,
  [FacilityType.PHARMACY]: SubscriptionPlanTier.PHARMACY,
  [FacilityType.LABORATORY]: SubscriptionPlanTier.LABORATORY,
  [FacilityType.RADIOLOGY]: SubscriptionPlanTier.RADIOLOGY,
};

export enum catalog_item_type {
  DIAGNOSIS = 'DIAGNOSIS',
  LAB_PANEL = 'LAB_PANEL',
  RADIOLOGY_PROTOCOL = 'RADIOLOGY_PROTOCOL',
  LETTER_TEMPLATE = 'LETTER_TEMPLATE',
  CHRONIC_CONDITION = 'CHRONIC_CONDITION',
}
