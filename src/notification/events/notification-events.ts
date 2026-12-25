import {
  notification_category,
  NotificationChannel,
  notification_priority,
} from 'src/common/enum/all.enum';

// ==================== Core Event Interface ====================

export interface NotificationEvent {
  type: string;
  category: notification_category;
  recipientIds: string[];
  channels: NotificationChannel[];
  title?: string;
  message?: string;
  data?: Record<string, any>;
  groupKey?: string;
  templateContext?: Record<string, any>;
  priority?: notification_priority;
  /**
   * Mass mailing (e.g. a blood request to many donors): emails go to the paced,
   * low-priority `notification-bulk` queue so they never delay normal notifications.
   */
  bulk?: boolean;
}

// ==================== Domain Event Payloads ====================

export interface AppointmentNotificationPayload {
  eventName: string;
  appointmentId: string;
  patientId: string;
  doctorId: string;
  clinicId?: string;
  branchId?: string;
  channels: NotificationChannel[];
  context: {
    doctorName?: string;
    patientName?: string;
    date?: string;
    time?: string;
    timeLeft?: string;
    clinicName?: string;
    reason?: string;
  };
  data?: Record<string, any>;
}

export interface QueueNotificationPayload {
  eventName: string;
  ticketId: string;
  sessionId: string;
  branchId?: string;
  patientId: string;
  channels: NotificationChannel[];
  context: {
    ticketNumber?: string;
    position?: number;
    roomName?: string;
    clinicName?: string;
    estimatedWait?: string;
  };
  data?: Record<string, any>;
}

export interface PrescriptionNotificationPayload {
  eventName: string;
  prescriptionId: string;
  patientId: string;
  doctorId?: string;
  channels: NotificationChannel[];
  context: {
    doctorName?: string;
    patientName?: string;
    daysLeft?: number;
    medicationNames?: string[];
  };
  data?: Record<string, any>;
}

export interface ChatNotificationPayload {
  eventName: string;
  conversationId: string;
  senderId: string;
  recipientIds: string[];
  channels: NotificationChannel[];
  context: {
    senderName?: string;
    messagePreview?: string;
    conversationTitle?: string;
  };
  data?: Record<string, any>;
}

export interface ClinicNotificationPayload {
  eventName: string;
  clinicId: string;
  requestId?: string;
  recipientIds: string[];
  channels: NotificationChannel[];
  context: {
    clinicName?: string;
    doctorName?: string;
    reason?: string;
  };
  data?: Record<string, any>;
}

export interface DocumentNotificationPayload {
  eventName: string;
  documentId: string;
  recipientIds: string[];
  channels: NotificationChannel[];
  context: {
    documentTitle?: string;
    sharedBy?: string;
    permissionType?: string;
  };
  data?: Record<string, any>;
}

export interface DoctorNotificationPayload {
  eventName: string;
  doctorId: string;
  leaveId?: string;
  recipientIds: string[];
  channels: NotificationChannel[];
  context: {
    doctorName?: string;
    startDate?: string;
    endDate?: string;
    leaveType?: string;
    reason?: string;
  };
  data?: Record<string, any>;
}

export interface VideoNotificationPayload {
  eventName: string;
  consultationId: string;
  appointmentId?: string;
  patientId: string;
  doctorId: string;
  channels: NotificationChannel[];
  context: {
    doctorName?: string;
    patientName?: string;
    scheduledTime?: string;
    roomUrl?: string;
  };
  data?: Record<string, any>;
}

export interface StockNotificationPayload {
  eventName: string;
  clinicId: string;
  recipientIds: string[];
  channels: NotificationChannel[];
  context: {
    medicationName?: string;
    currentStock?: number;
    threshold?: number;
    clinicName?: string;
  };
  data?: Record<string, any>;
}

export interface SecurityNotificationPayload {
  eventName: string;
  userId: string;
  channels: NotificationChannel[];
  context: {
    deviceInfo?: string;
    ipAddress?: string;
    location?: string;
    timestamp?: string;
  };
  data?: Record<string, any>;
}

export interface BillingNotificationPayload {
  eventName: string;
  invoiceId?: string;
  patientId: string;
  clinicId?: string;
  channels: NotificationChannel[];
  context: {
    invoiceAmount?: string;
    dueDate?: string;
    clinicName?: string;
    patientName?: string;
  };
  data?: Record<string, any>;
}

export interface InpatientNotificationPayload {
  eventName: string;
  admissionId?: string;
  patientId: string;
  clinicId?: string;
  channels: NotificationChannel[];
  context: {
    roomNumber?: string;
    bedNumber?: string;
    clinicName?: string;
    patientName?: string;
  };
  data?: Record<string, any>;
}

export interface SubscriptionNotificationPayload {
  eventName: string;
  clinicId: string;
  recipientIds: string[];
  channels: NotificationChannel[];
  context: {
    planName?: string;
    daysLeft?: number;
    clinicName?: string;
  };
  data?: Record<string, any>;
}

// ==================== Event Name Constants ====================

export const NOTIFICATION_EVENTS = {
  // Appointments
  APPOINTMENT_CREATED: 'appointment.created',
  APPOINTMENT_CONFIRMED: 'appointment.confirmed',
  APPOINTMENT_CANCELLED: 'appointment.cancelled',
  APPOINTMENT_RESCHEDULED: 'appointment.rescheduled',
  APPOINTMENT_REMINDER: 'appointment.reminder',
  APPOINTMENT_COMPLETED: 'appointment.completed',
  APPOINTMENT_NO_SHOW: 'appointment.noshow',

  // Queue
  QUEUE_TICKET_CALLED: 'queue.ticket.called',
  QUEUE_TURN_APPROACHING: 'queue.turn.approaching',
  QUEUE_POSITION_UPDATED: 'queue.position.updated',
  QUEUE_SESSION_OPENED: 'queue.session.opened',
  QUEUE_SESSION_PAUSED: 'queue.session.paused',
  QUEUE_SESSION_CLOSED: 'queue.session.closed',
  QUEUE_TICKET_CANCELLED: 'queue.ticket.cancelled',
  QUEUE_TICKET_TRANSFERRED: 'queue.ticket.transferred',

  // Prescriptions
  PRESCRIPTION_CREATED: 'prescription.created',
  PRESCRIPTION_FINALIZED: 'prescription.finalized',
  PRESCRIPTION_DISPENSED: 'prescription.dispensed',
  PRESCRIPTION_EXPIRING: 'prescription.expiring',
  PRESCRIPTION_EXPIRED: 'prescription.expired',

  // Chat
  CHAT_MESSAGE_NEW: 'chat.message.new',
  CHAT_MESSAGE_PINNED: 'chat.message.pinned',
  CHAT_USER_MENTIONED: 'chat.user.mentioned',

  // Clinic
  CLINIC_JOIN_REQUESTED: 'clinic.join.requested',
  CLINIC_JOIN_APPROVED: 'clinic.join.approved',
  CLINIC_JOIN_REJECTED: 'clinic.join.rejected',

  // Documents
  DOCUMENT_SHARED: 'document.shared',
  DOCUMENT_PERMISSION_GRANTED: 'document.permission.granted',
  DOCUMENT_PERMISSION_REVOKED: 'document.permission.revoked',

  // Doctor & Staff Leave & Schedule
  DOCTOR_LEAVE_APPROVED: 'doctor.leave.approved',
  DOCTOR_LEAVE_REJECTED: 'doctor.leave.rejected',
  DOCTOR_LEAVE_CREATED: 'doctor.leave.created',
  DOCTOR_LEAVE_REQUESTED: 'doctor.leave.requested',
  DOCTOR_SCHEDULE_CHANGED: 'doctor.schedule.changed',
  STAFF_LEAVE_REQUESTED: 'staff.leave.requested',
  STAFF_LEAVE_APPROVED: 'staff.leave.approved',
  STAFF_LEAVE_REJECTED: 'staff.leave.rejected',
  STAFF_SCHEDULE_CHANGED: 'staff.schedule.changed',

  // Video Consultation
  VIDEO_CONSULTATION_STARTING: 'video.consultation.starting',
  VIDEO_CONSULTATION_REMINDER: 'video.consultation.reminder',

  // Stock
  STOCK_LOW: 'stock.low',
  STOCK_OUT: 'stock.out',
  STOCK_EXPIRING: 'stock.expiring',

  // Security
  SECURITY_LOGIN_NEW_DEVICE: 'security.login.new_device',
  SECURITY_PASSWORD_CHANGED: 'security.password.changed',

  // Billing
  BILLING_INVOICE_GENERATED: 'billing.invoice.generated',
  BILLING_INVOICE_FINALIZED: 'billing.invoice.finalized',
  BILLING_PAYMENT_CONFIRMED: 'billing.payment.confirmed',

  // Inpatient
  INPATIENT_ADMISSION_CONFIRMED: 'inpatient.admission.confirmed',
  INPATIENT_DISCHARGE_READY: 'inpatient.discharge.ready',

  // Subscription
  SUBSCRIPTION_EXPIRY_WARNING: 'subscription.expiry.warning',
  SUBSCRIPTION_EXPIRED: 'subscription.expired',
  SUBSCRIPTION_RENEWED: 'subscription.renewed',

  // Calendar
  CALENDAR_EVENT_REMINDER: 'calendar.event.reminder',

  // Community
  COMMUNITY_REQUEST_NEARBY: 'community.request.nearby',
  COMMUNITY_REQUEST_RESPONSE: 'community.request.response',

  // Ancillary Orders
  ORDER_SUBMITTED: 'order.submitted',
  ORDER_SUBMITTED_URGENT: 'order.submitted_urgent',
  ORDER_RECEIVED: 'order.received',
  ORDER_IN_PROGRESS: 'order.in_progress',
  ORDER_RESULT_READY: 'order.result_ready',
  /** Clinic imaging without a report: the images are the result. */
  ORDER_IMAGES_READY: 'order.images_ready',
  ORDER_REDO_REQUESTED: 'order.redo_requested',
  ORDER_REDO_PLANNED: 'order.redo_planned',
  ORDER_REDO_IMAGES: 'order.redo_images',
  ORDER_IMAGES_PENDING: 'order.images_pending',
  ORDER_IMAGES_ADDED: 'order.images_added',
  ORDER_CRITICAL_FINDING: 'order.critical_finding',
  CRITICAL_FINDING_ALERT: 'order.critical_finding_alert',
  ORDER_REJECTED: 'order.rejected',
  ORDER_CANCELLED: 'order.cancelled',
  PATIENT_UPLOAD_REQUESTED: 'order.patient_upload_requested',
  PATIENT_UPLOAD_COMPLETED: 'order.patient_upload_completed',
} as const;

// ==================== Order Notification Payload ====================

export interface OrderNotificationPayload {
  eventName: string;
  orderId: string;
  accessionNumber: string;
  orderType: string;
  patientId: string;
  requesterId: string;
  recipientIds: string[];
  channels: NotificationChannel[];
  context: {
    patientName?: string;
    doctorName?: string;
    orderDescription?: string;
    facilityName?: string;
    priority?: string;
    reason?: string;
  };
  data?: Record<string, any>;
}

// ==================== Event-to-Category Mapping ====================

export const EVENT_CATEGORY_MAP: Record<string, notification_category> = {
  [NOTIFICATION_EVENTS.APPOINTMENT_CREATED]:
    notification_category.APPOINTMENT_CONFIRMED,
  [NOTIFICATION_EVENTS.APPOINTMENT_CONFIRMED]:
    notification_category.APPOINTMENT_CONFIRMED,
  [NOTIFICATION_EVENTS.APPOINTMENT_CANCELLED]:
    notification_category.APPOINTMENT_CANCELLED,
  [NOTIFICATION_EVENTS.APPOINTMENT_RESCHEDULED]:
    notification_category.APPOINTMENT_RESCHEDULED,
  [NOTIFICATION_EVENTS.APPOINTMENT_REMINDER]:
    notification_category.APPOINTMENT_REMINDER,
  [NOTIFICATION_EVENTS.APPOINTMENT_COMPLETED]:
    notification_category.APPOINTMENT_CHECK_IN,
  [NOTIFICATION_EVENTS.APPOINTMENT_NO_SHOW]:
    notification_category.APPOINTMENT_CHECK_IN,

  [NOTIFICATION_EVENTS.QUEUE_TICKET_CALLED]: notification_category.QUEUE_CALLED,
  [NOTIFICATION_EVENTS.QUEUE_TURN_APPROACHING]:
    notification_category.QUEUE_TURN_APPROACHING,
  [NOTIFICATION_EVENTS.QUEUE_POSITION_UPDATED]:
    notification_category.QUEUE_POSITION_UPDATE,
  [NOTIFICATION_EVENTS.QUEUE_SESSION_OPENED]:
    notification_category.QUEUE_SESSION_OPENED,
  [NOTIFICATION_EVENTS.QUEUE_SESSION_PAUSED]:
    notification_category.QUEUE_SESSION_PAUSED,
  [NOTIFICATION_EVENTS.QUEUE_SESSION_CLOSED]:
    notification_category.QUEUE_SESSION_CLOSED,
  [NOTIFICATION_EVENTS.QUEUE_TICKET_CANCELLED]:
    notification_category.QUEUE_TICKET_CANCELLED,
  [NOTIFICATION_EVENTS.QUEUE_TICKET_TRANSFERRED]:
    notification_category.QUEUE_CALLED,

  [NOTIFICATION_EVENTS.PRESCRIPTION_CREATED]:
    notification_category.PRESCRIPTION_READY,
  [NOTIFICATION_EVENTS.PRESCRIPTION_FINALIZED]:
    notification_category.PRESCRIPTION_READY,
  [NOTIFICATION_EVENTS.PRESCRIPTION_DISPENSED]:
    notification_category.PRESCRIPTION_UPDATED,
  [NOTIFICATION_EVENTS.PRESCRIPTION_EXPIRING]:
    notification_category.PRESCRIPTION_UPDATED,
  [NOTIFICATION_EVENTS.PRESCRIPTION_EXPIRED]:
    notification_category.PRESCRIPTION_UPDATED,

  [NOTIFICATION_EVENTS.CHAT_MESSAGE_NEW]: notification_category.NEW_MESSAGE,
  [NOTIFICATION_EVENTS.CHAT_MESSAGE_PINNED]: notification_category.NEW_MESSAGE,
  [NOTIFICATION_EVENTS.CHAT_USER_MENTIONED]: notification_category.NEW_MESSAGE,

  [NOTIFICATION_EVENTS.CLINIC_JOIN_REQUESTED]:
    notification_category.CLINIC_ANNOUNCEMENT,
  [NOTIFICATION_EVENTS.CLINIC_JOIN_APPROVED]:
    notification_category.CLINIC_ANNOUNCEMENT,
  [NOTIFICATION_EVENTS.CLINIC_JOIN_REJECTED]:
    notification_category.CLINIC_ANNOUNCEMENT,

  [NOTIFICATION_EVENTS.DOCUMENT_SHARED]: notification_category.DOCUMENT_SHARED,
  [NOTIFICATION_EVENTS.DOCUMENT_PERMISSION_GRANTED]:
    notification_category.DOCUMENT_SHARED,
  [NOTIFICATION_EVENTS.DOCUMENT_PERMISSION_REVOKED]:
    notification_category.DOCUMENT_SHARED,

  [NOTIFICATION_EVENTS.DOCTOR_LEAVE_APPROVED]:
    notification_category.LEAVE_REQUEST_STATUS,
  [NOTIFICATION_EVENTS.DOCTOR_LEAVE_REJECTED]:
    notification_category.LEAVE_REQUEST_STATUS,
  [NOTIFICATION_EVENTS.DOCTOR_LEAVE_CREATED]:
    notification_category.SCHEDULE_CHANGED,
  [NOTIFICATION_EVENTS.DOCTOR_SCHEDULE_CHANGED]:
    notification_category.SCHEDULE_CHANGED,
  [NOTIFICATION_EVENTS.STAFF_LEAVE_REQUESTED]:
    notification_category.LEAVE_REQUEST_STATUS,
  [NOTIFICATION_EVENTS.STAFF_LEAVE_APPROVED]:
    notification_category.LEAVE_REQUEST_STATUS,
  [NOTIFICATION_EVENTS.STAFF_LEAVE_REJECTED]:
    notification_category.LEAVE_REQUEST_STATUS,
  [NOTIFICATION_EVENTS.STAFF_SCHEDULE_CHANGED]:
    notification_category.SCHEDULE_CHANGED,

  [NOTIFICATION_EVENTS.VIDEO_CONSULTATION_STARTING]:
    notification_category.VIDEO_CALL_STARTED,
  [NOTIFICATION_EVENTS.VIDEO_CONSULTATION_REMINDER]:
    notification_category.VIDEO_CALL_REMINDER,

  [NOTIFICATION_EVENTS.STOCK_LOW]: notification_category.STOCK_ALERT,
  [NOTIFICATION_EVENTS.STOCK_OUT]: notification_category.STOCK_ALERT,
  [NOTIFICATION_EVENTS.STOCK_EXPIRING]: notification_category.STOCK_ALERT,

  [NOTIFICATION_EVENTS.SECURITY_LOGIN_NEW_DEVICE]:
    notification_category.LOGIN_ALERT,
  [NOTIFICATION_EVENTS.SECURITY_PASSWORD_CHANGED]:
    notification_category.PASSWORD_CHANGED,

  [NOTIFICATION_EVENTS.BILLING_INVOICE_GENERATED]:
    notification_category.INVOICE_GENERATED,
  [NOTIFICATION_EVENTS.BILLING_INVOICE_FINALIZED]:
    notification_category.INVOICE_FINALIZED,
  [NOTIFICATION_EVENTS.BILLING_PAYMENT_CONFIRMED]:
    notification_category.PAYMENT_CONFIRMED,

  [NOTIFICATION_EVENTS.INPATIENT_ADMISSION_CONFIRMED]:
    notification_category.ADMISSION_CONFIRMED,
  [NOTIFICATION_EVENTS.INPATIENT_DISCHARGE_READY]:
    notification_category.DISCHARGE_READY,

  [NOTIFICATION_EVENTS.SUBSCRIPTION_EXPIRY_WARNING]:
    notification_category.SUBSCRIPTION_EXPIRY_WARNING,
  [NOTIFICATION_EVENTS.SUBSCRIPTION_EXPIRED]:
    notification_category.SUBSCRIPTION_EXPIRED,
  [NOTIFICATION_EVENTS.SUBSCRIPTION_RENEWED]:
    notification_category.SUBSCRIPTION_RENEWED,

  [NOTIFICATION_EVENTS.CALENDAR_EVENT_REMINDER]:
    notification_category.CALENDAR_EVENT_REMINDER,

  [NOTIFICATION_EVENTS.COMMUNITY_REQUEST_NEARBY]:
    notification_category.COMMUNITY_REQUEST_NEARBY,
  [NOTIFICATION_EVENTS.COMMUNITY_REQUEST_RESPONSE]:
    notification_category.COMMUNITY_REQUEST_RESPONSE,

  // Ancillary Orders
  [NOTIFICATION_EVENTS.ORDER_SUBMITTED]: notification_category.ORDER_SUBMITTED,
  [NOTIFICATION_EVENTS.ORDER_SUBMITTED_URGENT]: notification_category.ORDER_SUBMITTED,
  [NOTIFICATION_EVENTS.ORDER_RECEIVED]: notification_category.ORDER_RECEIVED,
  [NOTIFICATION_EVENTS.ORDER_IN_PROGRESS]:
    notification_category.ORDER_IN_PROGRESS,
  [NOTIFICATION_EVENTS.ORDER_RESULT_READY]:
    notification_category.ORDER_RESULT_READY,
  [NOTIFICATION_EVENTS.CRITICAL_FINDING_ALERT]: notification_category.ORDER_CRITICAL_FINDING,
  [NOTIFICATION_EVENTS.ORDER_IMAGES_READY]: notification_category.ORDER_RESULT_READY,
  [NOTIFICATION_EVENTS.ORDER_REDO_REQUESTED]: notification_category.ORDER_SUBMITTED,
  [NOTIFICATION_EVENTS.ORDER_REDO_PLANNED]: notification_category.ORDER_IN_PROGRESS,
  [NOTIFICATION_EVENTS.ORDER_REDO_IMAGES]: notification_category.ORDER_IN_PROGRESS,
  [NOTIFICATION_EVENTS.ORDER_IMAGES_PENDING]: notification_category.ORDER_SUBMITTED,
  [NOTIFICATION_EVENTS.ORDER_IMAGES_ADDED]: notification_category.ORDER_RESULT_READY,
  [NOTIFICATION_EVENTS.ORDER_CRITICAL_FINDING]:
    notification_category.ORDER_CRITICAL_FINDING,
  [NOTIFICATION_EVENTS.ORDER_REJECTED]: notification_category.ORDER_REJECTED,
  [NOTIFICATION_EVENTS.ORDER_CANCELLED]: notification_category.ORDER_CANCELLED,
  [NOTIFICATION_EVENTS.PATIENT_UPLOAD_REQUESTED]:
    notification_category.PATIENT_UPLOAD_REQUESTED,
  [NOTIFICATION_EVENTS.PATIENT_UPLOAD_COMPLETED]:
    notification_category.PATIENT_UPLOAD_COMPLETED,
};
