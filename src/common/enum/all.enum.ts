export enum permission_type {
    READ,
    WRITE,
    READ_WRITE
}
export enum notification_type {
    APPOINTMENT_REMINDER,
    NEW_MESSAGE,
    PRESCRIPTION_READY,
    GENERAL_ALERT
}
export enum DaysOfTheWeek {
    SUNDAY = 'SUNDAY',
    MONDAY = 'MONDAY',
    TUESDAY = 'TUESDAY',
    WEDNESDAY = 'WEDNESDAY',
    THURSDAY = 'THURSDAY',
    FRIDAY = 'FRIDAY',
    SATURDAY = 'SATURDAY'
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
    LAB_TECHNICIAN = 'LAB_TECHNICIAN',
    RECEPTIONIST = 'RECEPTIONIST',
    SUPER_ADMIN = 'SUPER_ADMIN'
}

export enum gender_type {
    MALE = 'MALE',
    FEMALE = 'FEMALE',
    OTHER = 'OTHER'
}

export enum appointment_status {
    PENDING = 'PENDING',
    CONFIRMED = 'CONFIRMED',
    CHECKED_IN = 'CHECKED_IN',
    IN_PROGRESS = 'IN_PROGRESS',
    COMPLETED = 'COMPLETED',
    CANCELLED = 'CANCELLED',
    NO_SHOW = 'NO_SHOW',
    RESCHEDULED = 'RESCHEDULED'
}

export enum prescription_status {
    ACTIVE = 'ACTIVE',
    FILLED = 'FILLED',
    PARTIALLY_FILLED = 'PARTIALLY_FILLED',
    CANCELLED = 'CANCELLED',
    EXPIRED = 'EXPIRED',
    REFILLED = 'REFILLED'
}

export enum stock_status {
    IN_STOCK = 'IN_STOCK',
    LOW_STOCK = 'LOW_STOCK',
    OUT_OF_STOCK = 'OUT_OF_STOCK',
    EXPIRED = 'EXPIRED',
    DISCONTINUED = 'DISCONTINUED'
}

export enum clinic_type {
    GENERAL = 'GENERAL',
    SPECIALIZED = 'SPECIALIZED',
    DENTAL = 'DENTAL',
    PEDIATRIC = 'PEDIATRIC',
    CARDIOLOGY = 'CARDIOLOGY',
    ORTHOPEDIC = 'ORTHOPEDIC',
    DERMATOLOGY = 'DERMATOLOGY',
    OPHTHALMOLOGY = 'OPHTHALMOLOGY'
}

export enum CategoryType {
    GENERAL = 'GENERAL',
    MEDICATION = 'MEDICATION',
    EQUIPMENT = 'EQUIPMENT',
    SUPPLIES = 'SUPPLIES',
    DOCUMENTS = 'DOCUMENTS'
}

export enum chat_sender_type {
    USER = 'USER',
    DOCTOR = 'DOCTOR',
    CLINIC = 'CLINIC',
    SYSTEM = 'SYSTEM'
}

export enum uploader_type {
    USER = 'USER',
    DOCTOR = 'DOCTOR',
    CLINIC = 'CLINIC',
    LAB = 'LAB',
    SYSTEM = 'SYSTEM'
}

export enum permission_type {
    VIEW = 'VIEW',
    EDIT = 'EDIT',
    DELETE = 'DELETE',
    SHARE = 'SHARE',
    DOWNLOAD = 'DOWNLOAD'
}

export enum security_level {
    PUBLIC = 'PUBLIC',
    PRIVATE = 'PRIVATE',
    CONFIDENTIAL = 'CONFIDENTIAL',
    RESTRICTED = 'RESTRICTED'
}

export enum document_status {
    DRAFT = 'DRAFT',
    PENDING_REVIEW = 'PENDING_REVIEW',
    APPROVED = 'APPROVED',
    FINALIZED = 'FINALIZED',
    ARCHIVED = 'ARCHIVED'
}

export enum leave_type {
    SICK = 'SICK',
    VACATION = 'VACATION',
    PERSONAL = 'PERSONAL',
    EMERGENCY = 'EMERGENCY',
    CONFERENCE = 'CONFERENCE'
}

export enum leave_request_status {
    PENDING = 'PENDING',
    APPROVED = 'APPROVED',
    REJECTED = 'REJECTED',
    CANCELLED = 'CANCELLED'
}

export enum frequency_type {
    DAILY = 'DAILY',
    WEEKLY = 'WEEKLY',
    MONTHLY = 'MONTHLY',
    YEARLY = 'YEARLY'
}

export enum payment_status {
    PENDING = 'PENDING',
    COMPLETED = 'COMPLETED',
    FAILED = 'FAILED',
    REFUNDED = 'REFUNDED',
    PARTIALLY_REFUNDED = 'PARTIALLY_REFUNDED'
}

export enum notification_priority {
    LOW = 'LOW',
    NORMAL = 'NORMAL',
    HIGH = 'HIGH',
    URGENT = 'URGENT'
}

export enum insurance_status {
    ACTIVE = 'ACTIVE',
    EXPIRED = 'EXPIRED',
    SUSPENDED = 'SUSPENDED',
    PENDING_VERIFICATION = 'PENDING_VERIFICATION'
}
export enum blood_type {
    A_POSITIVE = 'A+',
    A_NEGATIVE = 'A-',
    B_POSITIVE = 'B+',
    B_NEGATIVE = 'B-',
    AB_POSITIVE = 'AB+',
    AB_NEGATIVE = 'AB-',
    O_POSITIVE = 'O+',
    O_NEGATIVE = 'O-'
}
export enum ConversationType {
    DIRECT = 'DIRECT',           // Patient ↔ Doctor
    GROUP = 'GROUP',             // Mixed group
    CLINIC_STAFF = 'CLINIC_STAFF', // ⭐ CLINIC DOCTORS ONLY
    APPOINTMENT = 'APPOINTMENT'  // Related to appointment
}
export enum ParticipantType {
    PATIENT = 'PATIENT',
    DOCTOR = 'DOCTOR',
    ADMIN = 'ADMIN',
    NURSE = 'NURSE'
}

export enum ParticipantRole {
    OWNER = 'OWNER',     // Created the conversation
    ADMIN = 'ADMIN',     // Can manage members
    MEMBER = 'MEMBER'    // Regular participant
}
export enum MessageType {
    TEXT = 'TEXT',
    IMAGE = 'IMAGE',
    FILE = 'FILE',
    VOICE = 'VOICE',
    SYSTEM = 'SYSTEM', // "Dr. Smith joined the conversation"
    APPOINTMENT_CREATED = 'APPOINTMENT_CREATED',
    PRESCRIPTION = 'PRESCRIPTION'
}
export enum SubscriptionPlan {
    MANAGEMENT = 'MANAGEMENT', // Management only, not displayed, no online appointments
    STANDARD = 'STANDARD',     // Management + online appointments, displayed in search
    PREMIUM = 'PREMIUM'        // All features, promoted everywhere
} 