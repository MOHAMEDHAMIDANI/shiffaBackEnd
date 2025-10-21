export enum role_type {
    USER,
    DOCTOR,
    CLINIC_ADMIN,
    PLATFORM_ADMIN
}

export enum gender_type {
    MALE,
    FEMALE,
    OTHER
}

export enum clinic_type {
    GENERAL,
    DENTAL,
    DERMATOLOGY,
    CARDIOLOGY,
    OTHER
}

export enum document_status {
    DRAFT,
    FINALIZED,
    VOIDED
}

export enum uploader_type {
    USER,
    CLINIC,
    DOCTOR
}

export enum security_level {
    PRIVATE,
    CLINICS_ONLY,
    SHARED
}

export enum appointment_status {
    PENDING,
    CONFIRMED,
    COMPLETED,
    CANCELLED,
    NO_SHOW
}

export enum stock_status {
    IN_STOCK,
    LOW,
    OUT_OF_STOCK
}

export enum leave_type {
    SICK,
    VACATION,
    OTHER
}

export enum chat_sender_type {
    USER,
    DOCTOR,
    CLINIC
}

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
export enum CategoryType {
    CLINIC_STOCK = 'CLINIC_STOCK',
    CLINIC_MEDICATION = 'CLINIC_MEDICATION',
    GENERAL = 'GENERAL'
}