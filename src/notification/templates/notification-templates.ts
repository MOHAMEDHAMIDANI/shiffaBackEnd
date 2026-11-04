// ==================== Notification i18n Templates ====================
// Supports Arabic (ar), French (fr), English (en)
// Mustache-style placeholders: {{variableName}}

export interface NotificationTemplate {
  title: string;
  body: string;
}

export type LanguageTemplates = Record<string, NotificationTemplate>;

export const NOTIFICATION_TEMPLATES: Record<string, LanguageTemplates> = {
  // ==================== Queue: Ticket Added (Doctor Notification) ====================
  'queue.ticket.added': {
    ar: {
      title: 'تذكرة جديدة في الطابور',
      body: 'المريض {{patientName}} أخذ تذكرة رقم {{ticketNumber}} عبر الإنترنت.',
    },
    fr: {
      title: 'Nouveau ticket en ligne',
      body: 'Le patient {{patientName}} a pris le ticket n° {{ticketNumber}} en ligne.',
    },
    en: {
      title: 'New Online Queue Ticket',
      body: 'Patient {{patientName}} took ticket #{{ticketNumber}} online.',
    },
  },
  // ==================== Appointments ====================
  'appointment.created': {
    ar: {
      title: 'موعد جديد',
      body: 'تم حجز موعد مع د. {{doctorName}} في {{date}} الساعة {{time}}',
    },
    fr: {
      title: 'Nouveau rendez-vous',
      body: 'Rendez-vous pris avec Dr. {{doctorName}} le {{date}} à {{time}}',
    },
    en: {
      title: 'New Appointment',
      body: 'Appointment booked with Dr. {{doctorName}} on {{date}} at {{time}}',
    },
  },

  'appointment.confirmed': {
    ar: {
      title: 'تأكيد الموعد',
      body: 'تم تأكيد موعدك مع د. {{doctorName}} في {{date}} الساعة {{time}}',
    },
    fr: {
      title: 'Rendez-vous confirmé',
      body: 'Votre rendez-vous avec Dr. {{doctorName}} le {{date}} à {{time}} est confirmé',
    },
    en: {
      title: 'Appointment Confirmed',
      body: 'Your appointment with Dr. {{doctorName}} on {{date}} at {{time}} is confirmed',
    },
  },

  'appointment.cancelled': {
    ar: {
      title: 'تم إلغاء الموعد',
      body: 'تم إلغاء موعدك مع د. {{doctorName}} المقرر في {{date}}',
    },
    fr: {
      title: 'Rendez-vous annulé',
      body: 'Votre rendez-vous avec Dr. {{doctorName}} prévu le {{date}} a été annulé',
    },
    en: {
      title: 'Appointment Cancelled',
      body: 'Your appointment with Dr. {{doctorName}} on {{date}} has been cancelled',
    },
  },

  'appointment.rescheduled': {
    ar: {
      title: 'تم تغيير الموعد',
      body: 'تم تغيير موعدك مع د. {{doctorName}} إلى {{date}} الساعة {{time}}',
    },
    fr: {
      title: 'Rendez-vous reporté',
      body: 'Votre rendez-vous avec Dr. {{doctorName}} a été reporté au {{date}} à {{time}}',
    },
    en: {
      title: 'Appointment Rescheduled',
      body: 'Your appointment with Dr. {{doctorName}} has been rescheduled to {{date}} at {{time}}',
    },
  },

  'appointment.needs_rescheduling': {
    ar: {
      title: 'إعادة جدولة الموعد مطلوبة',
      body: 'عذراً، موعدك مع د. {{doctorName}} في {{date}} لم يعد متاحاً. يرجى اختيار وقت آخر. السبب: {{reason}}',
    },
    fr: {
      title: 'Reprogrammation requise',
      body: "Désolé, votre rendez-vous avec Dr. {{doctorName}} le {{date}} n'est plus disponible. Veuillez choisir une autre heure. Raison: {{reason}}",
    },
    en: {
      title: 'Rescheduling Required',
      body: 'Sorry, your appointment with Dr. {{doctorName}} on {{date}} is no longer available. Please select another time. Reason: {{reason}}',
    },
  },

  'appointment.reminder': {
    ar: {
      title: 'تذكير بالموعد',
      body: 'موعدك مع د. {{doctorName}} بعد {{timeLeft}}',
    },
    fr: {
      title: 'Rappel de rendez-vous',
      body: 'Votre rendez-vous avec Dr. {{doctorName}} est dans {{timeLeft}}',
    },
    en: {
      title: 'Appointment Reminder',
      body: 'Your appointment with Dr. {{doctorName}} is in {{timeLeft}}',
    },
  },

  'appointment.completed': {
    ar: {
      title: 'تم إكمال الموعد',
      body: 'تم إكمال موعدك مع د. {{doctorName}} بنجاح',
    },
    fr: {
      title: 'Rendez-vous terminé',
      body: 'Votre rendez-vous avec Dr. {{doctorName}} est terminé',
    },
    en: {
      title: 'Appointment Completed',
      body: 'Your appointment with Dr. {{doctorName}} has been completed',
    },
  },

  'appointment.noshow': {
    ar: {
      title: 'غياب عن الموعد',
      body: 'تم تسجيل غيابك عن الموعد مع د. {{doctorName}} في {{date}}',
    },
    fr: {
      title: 'Absence au rendez-vous',
      body: 'Votre absence au rendez-vous avec Dr. {{doctorName}} le {{date}} a été enregistrée',
    },
    en: {
      title: 'Appointment No-Show',
      body: 'You were marked as no-show for your appointment with Dr. {{doctorName}} on {{date}}',
    },
  },

  // ==================== Queue ====================
  'queue.ticket.called': {
    ar: {
      title: 'حان دورك!',
      body: 'تذكرتك رقم {{ticketNumber}} تم استدعاؤها في {{clinicName}}',
    },
    fr: {
      title: "C'est votre tour !",
      body: 'Votre ticket n° {{ticketNumber}} a été appelé à {{clinicName}}',
    },
    en: {
      title: "It's your turn!",
      body: 'Your ticket #{{ticketNumber}} has been called at {{clinicName}}',
    },
  },

  'queue.ticket.service.started': {
    ar: {
      title: 'الاستشارة قيد التقدم',
      body: 'بدأت استشارتك الآن',
    },
    fr: {
      title: 'Consultation en cours',
      body: 'Votre consultation a commencé',
    },
    en: {
      title: 'Consultation in progress',
      body: 'Your consultation has started',
    },
  },

  'queue.turn.approaching': {
    ar: {
      title: 'دورك يقترب',
      body: 'أنت رقم {{position}} في الطابور. استعد!',
    },
    fr: {
      title: 'Votre tour approche',
      body: 'Vous êtes le numéro {{position}} dans la file. Préparez-vous!',
    },
    en: {
      title: 'Your turn is approaching',
      body: "You're #{{position}} in the queue. Get ready!",
    },
  },

  'queue.position.updated': {
    ar: {
      title: 'تحديث موقعك في الطابور',
      body: 'أنت الآن رقم {{position}} في الطابور',
    },
    fr: {
      title: 'Mise à jour de position',
      body: 'Vous êtes maintenant le numéro {{position}} dans la file',
    },
    en: {
      title: 'Queue Position Updated',
      body: "You're now #{{position}} in the queue",
    },
  },

  'queue.session.opened': {
    ar: {
      title: 'تم فتح الطابور',
      body: 'تم فتح الطابور في {{clinicName}}. يمكنك الانضمام الآن.',
    },
    fr: {
      title: 'File ouverte',
      body: 'La file est ouverte à {{clinicName}}. Vous pouvez rejoindre.',
    },
    en: {
      title: 'Queue Opened',
      body: 'Queue is now open at {{clinicName}}. You can join now.',
    },
  },

  'queue.session.paused': {
    ar: {
      title: 'تم إيقاف الطابور',
      body: 'تم إيقاف الطابور في {{clinicName}} مؤقتاً',
    },
    fr: {
      title: 'File en pause',
      body: 'La file à {{clinicName}} est en pause',
    },
    en: {
      title: 'Queue Paused',
      body: 'Queue at {{clinicName}} is temporarily paused',
    },
  },

  'queue.session.closed': {
    ar: {
      title: 'تم إغلاق الطابور',
      body: 'تم إغلاق الطابور في {{clinicName}}',
    },
    fr: {
      title: 'File fermée',
      body: 'La file à {{clinicName}} est fermée',
    },
    en: {
      title: 'Queue Closed',
      body: 'Queue at {{clinicName}} is now closed',
    },
  },

  'queue.ticket.cancelled': {
    ar: {
      title: 'تم إلغاء التذكرة',
      body: 'تم إلغاء تذكرتك رقم {{ticketNumber}} في {{clinicName}}',
    },
    fr: {
      title: 'Ticket annulé',
      body: 'Votre ticket n° {{ticketNumber}} à {{clinicName}} a été annulé',
    },
    en: {
      title: 'Ticket Cancelled',
      body: 'Your ticket #{{ticketNumber}} at {{clinicName}} has been cancelled',
    },
  },

  'queue.ticket.transferred': {
    ar: {
      title: 'تم تحويل تذكرتك',
      body: 'تم تحويل تذكرتك {{ticketNumber}} إلى طابور آخر',
    },
    fr: {
      title: 'Ticket transféré',
      body: 'Votre ticket {{ticketNumber}} a été transféré à une autre file',
    },
    en: {
      title: 'Ticket Transferred',
      body: 'Your ticket {{ticketNumber}} has been transferred to another queue',
    },
  },

  // ==================== Prescriptions ====================
  'prescription.created': {
    ar: {
      title: 'وصفة طبية جديدة',
      body: 'أصدر د. {{doctorName}} وصفة طبية جديدة لك',
    },
    fr: {
      title: 'Nouvelle ordonnance',
      body: 'Dr. {{doctorName}} a émis une nouvelle ordonnance pour vous',
    },
    en: {
      title: 'New Prescription',
      body: 'Dr. {{doctorName}} has issued a new prescription for you',
    },
  },

  'prescription.dispensed': {
    ar: {
      title: 'تم صرف الوصفة',
      body: 'تم صرف وصفتك الطبية بنجاح',
    },
    fr: {
      title: 'Ordonnance dispensée',
      body: 'Votre ordonnance a été dispensée avec succès',
    },
    en: {
      title: 'Prescription Dispensed',
      body: 'Your prescription has been successfully dispensed',
    },
  },

  'prescription.expiring': {
    ar: {
      title: 'وصفة طبية على وشك الانتهاء',
      body: 'ستنتهي صلاحية وصفتك الطبية في {{daysLeft}} أيام',
    },
    fr: {
      title: 'Ordonnance bientôt expirée',
      body: 'Votre ordonnance expire dans {{daysLeft}} jours',
    },
    en: {
      title: 'Prescription Expiring',
      body: 'Your prescription expires in {{daysLeft}} days',
    },
  },

  'prescription.expired': {
    ar: {
      title: 'انتهت صلاحية الوصفة',
      body: 'انتهت صلاحية وصفتك الطبية. يرجى مراجعة طبيبك.',
    },
    fr: {
      title: 'Ordonnance expirée',
      body: 'Votre ordonnance a expiré. Veuillez consulter votre médecin.',
    },
    en: {
      title: 'Prescription Expired',
      body: 'Your prescription has expired. Please consult your doctor.',
    },
  },

  // ==================== Chat ====================
  'chat.message.new': {
    ar: { title: 'رسالة جديدة', body: '{{senderName}}: {{messagePreview}}' },
    fr: {
      title: 'Nouveau message',
      body: '{{senderName}}: {{messagePreview}}',
    },
    en: { title: 'New Message', body: '{{senderName}}: {{messagePreview}}' },
  },

  'chat.message.pinned': {
    ar: {
      title: 'رسالة مثبتة',
      body: 'قام {{senderName}} بتثبيت رسالة في {{conversationTitle}}.',
    },
    fr: {
      title: 'Message Épinglé',
      body: '{{senderName}} a épinglé un message dans {{conversationTitle}}.',
    },
    en: {
      title: 'Message Pinned',
      body: 'A message was pinned by {{senderName}}',
    },
  },

  'chat.user.mentioned': {
    ar: {
      title: 'تمت الإشارة إليك',
      body: 'أشار إليك {{senderName}} في محادثة: "{{messagePreview}}"',
    },
    fr: {
      title: 'Vous avez été mentionné',
      body: '{{senderName}} vous a mentionné: "{{messagePreview}}"',
    },
    en: {
      title: 'You were mentioned',
      body: '{{senderName}} mentioned you: "{{messagePreview}}"',
    },
  },

  // ==================== Clinic ====================
  'clinic.join.requested': {
    ar: {
      title: 'طلب انضمام جديد',
      body: 'عيادة {{clinicName}} تطلب انضمامك',
    },
    fr: {
      title: "Demande d'adhésion",
      body: 'La clinique {{clinicName}} souhaite vous recruter',
    },
    en: {
      title: 'Join Request',
      body: '{{clinicName}} clinic wants you to join',
    },
  },

  'clinic.join.approved': {
    ar: {
      title: 'تم قبول طلب الانضمام',
      body: 'تم قبول طلب الانضمام إلى عيادة {{clinicName}}',
    },
    fr: {
      title: "Demande d'adhésion acceptée",
      body: "Votre demande d'adhésion à {{clinicName}} a été acceptée",
    },
    en: {
      title: 'Join Request Approved',
      body: 'Your request to join {{clinicName}} has been approved',
    },
  },

  'clinic.join.rejected': {
    ar: {
      title: 'تم رفض طلب الانضمام',
      body: 'تم رفض طلب الانضمام إلى عيادة {{clinicName}}',
    },
    fr: {
      title: "Demande d'adhésion refusée",
      body: "Votre demande d'adhésion à {{clinicName}} a été refusée",
    },
    en: {
      title: 'Join Request Rejected',
      body: 'Your request to join {{clinicName}} has been rejected',
    },
  },

  // ==================== Documents ====================
  'document.shared': {
    ar: {
      title: 'مستند جديد',
      body: 'تمت مشاركة مستند طبي معك من {{sharedBy}}',
    },
    fr: {
      title: 'Document partagé',
      body: 'Un document médical a été partagé avec vous par {{sharedBy}}',
    },
    en: {
      title: 'Document Shared',
      body: 'A medical document has been shared with you by {{sharedBy}}',
    },
  },

  'document.permission.granted': {
    ar: {
      title: 'صلاحية جديدة',
      body: 'تم منحك صلاحية {{permissionType}} لمستند طبي',
    },
    fr: {
      title: 'Permission accordée',
      body: 'La permission {{permissionType}} a été accordée pour un document médical',
    },
    en: {
      title: 'Permission Granted',
      body: 'You have been granted {{permissionType}} access to a medical document',
    },
  },

  'document.permission.revoked': {
    ar: {
      title: 'إلغاء صلاحية',
      body: 'تم إلغاء صلاحيتك للوصول إلى مستند طبي',
    },
    fr: {
      title: 'Permission révoquée',
      body: "Votre permission d'accès à un document médical a été révoquée",
    },
    en: {
      title: 'Permission Revoked',
      body: 'Your access to a medical document has been revoked',
    },
  },

  // ==================== Doctor ====================
  'doctor.leave.approved': {
    ar: {
      title: 'تمت الموافقة على الإجازة',
      body: 'تمت الموافقة على طلب إجازتك من {{startDate}} إلى {{endDate}}',
    },
    fr: {
      title: 'Congé approuvé',
      body: 'Votre demande de congé du {{startDate}} au {{endDate}} a été approuvée',
    },
    en: {
      title: 'Leave Approved',
      body: 'Your leave request from {{startDate}} to {{endDate}} has been approved',
    },
  },

  'doctor.leave.rejected': {
    ar: {
      title: 'تم رفض طلب الإجازة',
      body: 'تم رفض طلب إجازتك. السبب: {{reason}}',
    },
    fr: {
      title: 'Congé refusé',
      body: 'Votre demande de congé a été refusée. Raison: {{reason}}',
    },
    en: {
      title: 'Leave Rejected',
      body: 'Your leave request has been rejected. Reason: {{reason}}',
    },
  },

  'doctor.leave.created': {
    ar: {
      title: 'إشعار غياب الطبيب',
      body: 'د. {{doctorName}} سيكون غائباً من {{startDate}} إلى {{endDate}}. قد يتأثر موعدك.',
    },
    fr: {
      title: 'Absence du médecin',
      body: 'Dr. {{doctorName}} sera absent du {{startDate}} au {{endDate}}. Votre rendez-vous peut être affecté.',
    },
    en: {
      title: 'Doctor Leave Notice',
      body: 'Dr. {{doctorName}} will be away from {{startDate}} to {{endDate}}. Your appointment may be affected.',
    },
  },

  'doctor.leave.requested': {
    ar: {
      title: 'طلب إجازة جديد',
      body: 'قدم د. {{doctorName}} طلب إجازة من {{startDate}} إلى {{endDate}} في انتظار موافقتك.',
    },
    fr: {
      title: 'Nouvelle demande de congé',
      body: 'Dr. {{doctorName}} a soumis une demande de congé du {{startDate}} au {{endDate}} en attente de validation.',
    },
    en: {
      title: 'New Leave Request',
      body: 'Dr. {{doctorName}} submitted a leave request from {{startDate}} to {{endDate}} awaiting approval.',
    },
  },

  'staff.leave.requested': {
    ar: {
      title: 'طلب إجازة موظف',
      body: 'قدم الموظف {{staffName}} طلب إجازة من {{startDate}} إلى {{endDate}} في انتظار موافقتك.',
    },
    fr: {
      title: 'Demande de congé employé',
      body: '{{staffName}} a soumis une demande de congé du {{startDate}} au {{endDate}} en attente de validation.',
    },
    en: {
      title: 'Staff Leave Request',
      body: '{{staffName}} submitted a leave request from {{startDate}} to {{endDate}} awaiting approval.',
    },
  },

  'staff.leave.approved': {
    ar: {
      title: 'تمت الموافقة على الإجازة',
      body: 'تمت الموافقة على طلب إجازتك من {{startDate}} إلى {{endDate}}',
    },
    fr: {
      title: 'Congé approuvé',
      body: 'Votre demande de congé du {{startDate}} au {{endDate}} a été approuvée',
    },
    en: {
      title: 'Leave Approved',
      body: 'Your leave request from {{startDate}} to {{endDate}} has been approved',
    },
  },

  'staff.leave.rejected': {
    ar: {
      title: 'تم رفض طلب الإجازة',
      body: 'تم رفض طلب إجازتك. السبب: {{reason}}',
    },
    fr: {
      title: 'Congé refusé',
      body: 'Votre demande de congé a été refusée. Raison: {{reason}}',
    },
    en: {
      title: 'Leave Rejected',
      body: 'Your leave request has been rejected. Reason: {{reason}}',
    },
  },

  // ==================== Video Consultation ====================
  'video.consultation.starting': {
    ar: {
      title: 'بدء الاستشارة بالفيديو',
      body: 'استشارتك بالفيديو مع د. {{doctorName}} تبدأ الآن',
    },
    fr: {
      title: 'Consultation vidéo',
      body: 'Votre consultation vidéo avec Dr. {{doctorName}} commence maintenant',
    },
    en: {
      title: 'Video Consultation Starting',
      body: 'Your video consultation with Dr. {{doctorName}} is starting now',
    },
  },

  'video.consultation.reminder': {
    ar: {
      title: 'تذكير بالاستشارة عبر الفيديو',
      body: 'استشارتك بالفيديو مع د. {{doctorName}} بعد {{timeLeft}}',
    },
    fr: {
      title: 'Rappel consultation vidéo',
      body: 'Votre consultation vidéo avec Dr. {{doctorName}} est dans {{timeLeft}}',
    },
    en: {
      title: 'Video Consultation Reminder',
      body: 'Your video consultation with Dr. {{doctorName}} is in {{timeLeft}}',
    },
  },

  // ==================== Stock ====================
  'stock.low': {
    ar: {
      title: 'تنبيه المخزون',
      body: 'مخزون {{medicationName}} منخفض ({{currentStock}} متبقي)',
    },
    fr: {
      title: 'Alerte stock',
      body: 'Stock de {{medicationName}} faible ({{currentStock}} restant)',
    },
    en: {
      title: 'Stock Alert',
      body: '{{medicationName}} stock is low ({{currentStock}} remaining)',
    },
  },

  // ==================== Security ====================
  'security.login.new_device': {
    ar: {
      title: 'تسجيل دخول جديد',
      body: 'تم تسجيل الدخول من جهاز جديد: {{deviceInfo}}',
    },
    fr: {
      title: 'Nouvelle connexion',
      body: 'Connexion depuis un nouvel appareil: {{deviceInfo}}',
    },
    en: {
      title: 'New Login',
      body: 'Login from a new device: {{deviceInfo}}',
    },
  },

  'security.password.changed': {
    ar: {
      title: 'تم تغيير كلمة المرور',
      body: 'تم تغيير كلمة مرور حسابك بنجاح',
    },
    fr: {
      title: 'Mot de passe modifié',
      body: 'Le mot de passe de votre compte a été modifié avec succès',
    },
    en: {
      title: 'Password Changed',
      body: 'Your account password has been successfully changed',
    },
  },

  // ==================== Calendar Events ====================
  'calendar.event.reminder': {
    ar: {
      title: 'تذكير بالحدث: {{eventTitle}}',
      body: 'الحدث "{{eventTitle}}" يبدأ بعد {{timeLeft}}',
    },
    fr: {
      title: 'Rappel: {{eventTitle}}',
      body: 'L\'événement "{{eventTitle}}" commence dans {{timeLeft}}',
    },
    en: {
      title: 'Reminder: {{eventTitle}}',
      body: 'Event "{{eventTitle}}" starts in {{timeLeft}}',
    },
  },

  // ==================== Community Requests ====================
  'community.request.nearby': {
    ar: {
      title: 'طلب مساعدة قريب منك',
      body: '{{requestTitle}} — {{requestDescription}}',
    },
    fr: {
      title: "Demande d'aide à proximité",
      body: '{{requestTitle}} — {{requestDescription}}',
    },
    en: {
      title: 'Help request nearby',
      body: '{{requestTitle}} — {{requestDescription}}',
    },
  },

  'community.request.response': {
    ar: {
      title: 'رد جديد على طلبك',
      body: '{{responderName}} رد على طلبك "{{requestTitle}}"',
    },
    fr: {
      title: 'Nouvelle réponse à votre demande',
      body: '{{responderName}} a répondu à votre demande "{{requestTitle}}"',
    },
    en: {
      title: 'New response to your request',
      body: '{{responderName}} responded to your request "{{requestTitle}}"',
    },
  },

  'doctor.schedule.changed': {
    ar: {
      title: 'تعديل جدول العمل',
      body: 'تم تعديل ساعات عملك من قبل إدارة العيادة.',
    },
    fr: {
      title: 'Modification de vos horaires de travail',
      body: 'Vos horaires de travail ont été mis à jour par l\'administration de la clinique.',
    },
    en: {
      title: 'Working Hours Updated',
      body: 'Your working hours have been updated by the clinic administration.',
    },
  },

  'staff.schedule.changed': {
    ar: {
      title: 'تعديل جدول العمل',
      body: 'تم تعديل جدول عملك من قبل إدارة العيادة.',
    },
    fr: {
      title: 'Modification de vos horaires de travail',
      body: 'Votre planning de travail a été mis à jour par l\'administration de la clinique.',
    },
    en: {
      title: 'Work Schedule Updated',
      body: 'Your work schedule has been updated by the clinic administration.',
    },
  },

  'order.patient_upload_requested': {
    ar: {
      title: 'طلب مستند طبي من الطبيب',
      body: 'يطلب منك {{doctorName}} إرسال المستند: {{documentName}}',
    },
    fr: {
      title: 'Demande de document médical',
      body: '{{doctorName}} vous demande de lui envoyer le document : {{documentName}}',
    },
    en: {
      title: 'Medical Document Request',
      body: '{{doctorName}} needs you to send the document: {{documentName}}',
    },
  },
};
