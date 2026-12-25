// ==================== Notification i18n Templates ====================
// Supports Arabic (ar), French (fr), English (en)
// Mustache-style placeholders: {{variableName}}

export interface NotificationTemplate {
  title: string;
  body: string;
}

export type LanguageTemplates = Record<string, NotificationTemplate>;

export const NOTIFICATION_TEMPLATES: Record<string, LanguageTemplates> = {
  // ==================== Orders: radiology request taken over by another center ====================
  'order.transferred': {
    ar: {
      title: 'تغيّر مركز الأشعة',
      body: 'سيُجرى الفحص {{accessionNumber}} في {{centerName}}. سيصلك التقرير كالمعتاد.',
    },
    fr: {
      title: 'Examen pris en charge par un autre centre',
      body: "L'examen {{accessionNumber}} sera réalisé à {{centerName}}. Le compte rendu vous parviendra comme d'habitude.",
    },
    en: {
      title: 'Exam moved to another center',
      body: 'Exam {{accessionNumber}} will be done at {{centerName}}. The report will reach you as usual.',
    },
  },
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

  'prescription.finalized': {
    ar: {
      title: 'وصفتك الطبية جاهزة',
      body: 'أكمل د. {{doctorName}} وصفتك الطبية. يمكنك الآن صرفها من صيدلية قريبة',
    },
    fr: {
      title: 'Votre ordonnance est prête',
      body: 'Dr. {{doctorName}} a finalisé votre ordonnance. Vous pouvez la faire délivrer dans une pharmacie proche',
    },
    en: {
      title: 'Your prescription is ready',
      body: 'Dr. {{doctorName}} finalized your prescription. You can get it dispensed at a nearby pharmacy',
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
    ar: { title: 'دعوة للانضمام إلى مؤسسة', body: 'تدعوك {{clinicName}} للعمل معها. افتح الدعوة للقبول أو الرفض.' },
    fr: { title: 'Invitation à rejoindre un établissement', body: '{{clinicName}} vous invite à travailler chez eux. Ouvrez l\'invitation pour accepter ou refuser.' },
    en: { title: 'Invitation to join a facility', body: '{{clinicName}} invites you to work with them. Open the invitation to accept or decline.' },
  },

  'clinic.join.approved': {
    ar: { title: 'تم قبول الدعوة', body: 'قبل الدكتور {{doctorName}} دعوتك إلى {{clinicName}}.' },
    fr: { title: 'Invitation acceptée', body: 'Dr {{doctorName}} a accepté votre invitation à {{clinicName}}.' },
    en: { title: 'Invitation accepted', body: 'Dr {{doctorName}} accepted your invitation to {{clinicName}}.' },
  },

  'clinic.join.rejected': {
    ar: { title: 'تم رفض الدعوة', body: 'رفض الدكتور {{doctorName}} دعوتك إلى {{clinicName}}.' },
    fr: { title: 'Invitation refusée', body: 'Dr {{doctorName}} a refusé votre invitation à {{clinicName}}.' },
    en: { title: 'Invitation declined', body: 'Dr {{doctorName}} declined your invitation to {{clinicName}}.' },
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

  'referral.received': {
    ar: { title: 'إحالة جديدة', body: 'أحال إليك {{fromName}} المريض {{patientName}} — {{reason}}' },
    fr: { title: 'Nouvelle orientation', body: '{{fromName}} vous adresse {{patientName}} — {{reason}}' },
    en: { title: 'New referral', body: '{{fromName}} referred {{patientName}} to you — {{reason}}' },
  },
  'referral.accepted': {
    ar: { title: 'تم قبول الإحالة', body: 'قبل {{toName}} إحالة المريض {{patientName}}' },
    fr: { title: 'Orientation acceptée', body: '{{toName}} a accepté l’orientation de {{patientName}}' },
    en: { title: 'Referral accepted', body: '{{toName}} accepted the referral of {{patientName}}' },
  },
  'referral.declined': {
    ar: { title: 'تم رفض الإحالة', body: 'رفض {{toName}} إحالة المريض {{patientName}}' },
    fr: { title: 'Orientation refusée', body: '{{toName}} a décliné l’orientation de {{patientName}}' },
    en: { title: 'Referral declined', body: '{{toName}} declined the referral of {{patientName}}' },
  },
  'referral.completed': {
    ar: { title: 'اكتملت الإحالة', body: 'أنهى {{toName}} متابعة المريض {{patientName}}' },
    fr: { title: 'Orientation terminée', body: '{{toName}} a terminé la prise en charge de {{patientName}}' },
    en: { title: 'Referral completed', body: '{{toName}} completed the referral of {{patientName}}' },
  },
  'referral.cancelled': {
    ar: { title: 'أُلغيت الإحالة', body: 'ألغى {{fromName}} إحالة المريض {{patientName}}' },
    fr: { title: 'Orientation annulée', body: '{{fromName}} a annulé l’orientation de {{patientName}}' },
    en: { title: 'Referral cancelled', body: '{{fromName}} cancelled the referral of {{patientName}}' },
  },
  'referral.patient_informed': {
    ar: { title: 'تمت إحالتك إلى طبيب', body: 'أحالك {{fromName}} إلى {{toName}}. تمت مشاركة المستندات اللازمة معه.' },
    fr: { title: 'Vous avez été orienté', body: '{{fromName}} vous a orienté vers {{toName}}. Les documents utiles lui ont été partagés.' },
    en: { title: 'You were referred', body: '{{fromName}} referred you to {{toName}}. The relevant documents were shared with them.' },
  },
  'document.access_requested': {
    ar: { title: 'طلب وصول إلى ملفك', body: '{{requesterName}} يطلب الوصول إلى {{count}} مستند(ات) من ملفك الطبي' },
    fr: { title: "Demande d'accès à votre dossier", body: "{{requesterName}} demande l'accès à {{count}} document(s) de votre dossier" },
    en: { title: 'Access request', body: '{{requesterName}} is asking to access {{count}} document(s) in your record' },
  },
  'document.access_approved': {
    ar: { title: 'تمت الموافقة على طلبك', body: 'وافق {{responderName}} على الوصول إلى {{count}} مستند(ات)' },
    fr: { title: 'Accès accordé', body: "{{responderName}} a accordé l'accès à {{count}} document(s)" },
    en: { title: 'Access granted', body: '{{responderName}} granted access to {{count}} document(s)' },
  },
  'document.access_denied': {
    ar: { title: 'تم رفض طلبك', body: 'رفض {{responderName}} طلب الوصول إلى المستندات' },
    fr: { title: 'Accès refusé', body: "{{responderName}} a refusé la demande d'accès" },
    en: { title: 'Access denied', body: '{{responderName}} declined the access request' },
  },
  'document.access_revoked': {
    ar: { title: 'إلغاء صلاحية', body: 'تم إلغاء وصولك إلى «{{documentTitle}}»' },
    fr: { title: 'Accès révoqué', body: "Votre accès à « {{documentTitle}} » a été révoqué" },
    en: { title: 'Access revoked', body: 'Your access to "{{documentTitle}}" was revoked' },
  },
  'document.emergency_access': {
    ar: { title: 'وصول طارئ إلى ملفك', body: 'فتح {{accessorName}} {{count}} مستند(ات) من ملفك في إطار وصول طارئ' },
    fr: { title: "Accès d'urgence à votre dossier", body: "{{accessorName}} a ouvert {{count}} document(s) de votre dossier en accès d'urgence" },
    en: { title: 'Emergency access to your record', body: '{{accessorName}} opened {{count}} document(s) of your record under emergency access' },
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

  'stock.out': {
    ar: {
      title: 'نفاد المخزون',
      body: 'نفد مخزون {{medicationName}}',
    },
    fr: {
      title: 'Rupture de stock',
      body: '{{medicationName}} est en rupture de stock',
    },
    en: {
      title: 'Out of stock',
      body: '{{medicationName}} is out of stock',
    },
  },

  'stock.expiring': {
    ar: {
      title: 'منتجات قريبة من انتهاء الصلاحية',
      body: '{{count}} دفعة تنتهي صلاحيتها خلال {{days}} يومًا',
    },
    fr: {
      title: 'Péremptions proches',
      body: '{{count}} lot(s) arrivent à péremption dans les {{days}} prochains jours',
    },
    en: {
      title: 'Products expiring soon',
      body: '{{count}} batch(es) expire within the next {{days}} days',
    },
  },

  'rx_journey.request_new': {
    ar: { title: 'وصفة جديدة من مريض', body: 'طلب جديد {{number}} في انتظار ردكم' },
    fr: { title: 'Nouvelle ordonnance patient', body: 'La demande {{number}} attend votre réponse' },
    en: { title: 'New patient prescription', body: 'Request {{number}} is waiting for your answer' },
  },
  'rx_journey.request_cancelled': {
    ar: { title: 'طلب ملغى', body: 'ألغى المريض الطلب {{number}}' },
    fr: { title: 'Demande annulée', body: 'Le patient a annulé la demande {{number}}' },
    en: { title: 'Request cancelled', body: 'The patient cancelled request {{number}}' },
  },
  'rx_journey.request_accepted': {
    ar: { title: 'تم قبول وصفتك', body: 'قبلت صيدلية {{pharmacyName}} وصفتك. الأدوية محجوزة لك' },
    fr: { title: 'Ordonnance acceptée', body: '{{pharmacyName}} a accepté votre ordonnance. Vos médicaments sont réservés' },
    en: { title: 'Prescription accepted', body: '{{pharmacyName}} accepted your prescription. Your medications are on hold' },
  },
  'rx_journey.request_rejected': {
    ar: { title: 'تعذر تلبية طلبك', body: 'لم تتمكن صيدلية {{pharmacyName}} من تلبية طلبك. اختر صيدلية أخرى' },
    fr: { title: 'Demande refusée', body: "{{pharmacyName}} ne peut pas servir votre ordonnance. Choisissez une autre pharmacie" },
    en: { title: 'Request declined', body: '{{pharmacyName}} cannot fill your prescription. Choose another pharmacy' },
  },
  'rx_journey.request_ready': {
    ar: { title: 'طلبك جاهز', body: 'أدويتك جاهزة في صيدلية {{pharmacyName}}' },
    fr: { title: 'Votre commande est prête', body: 'Vos médicaments sont prêts chez {{pharmacyName}}' },
    en: { title: 'Your order is ready', body: 'Your medications are ready at {{pharmacyName}}' },
  },
  'rx_journey.request_expired': {
    ar: { title: 'انتهت صلاحية الطلب', body: 'انتهت صلاحية طلبك {{number}} لدى {{pharmacyName}}. يمكنك اختيار صيدلية أخرى' },
    fr: { title: 'Demande expirée', body: 'Votre demande {{number}} chez {{pharmacyName}} a expiré. Vous pouvez choisir une autre pharmacie' },
    en: { title: 'Request expired', body: 'Your request {{number}} at {{pharmacyName}} expired. You can choose another pharmacy' },
  },
  'rx_journey.out_for_delivery': {
    ar: { title: 'طلبك في الطريق', body: 'غادر طلبك صيدلية {{pharmacyName}}. جهّز رمز التسليم' },
    fr: { title: 'Votre commande est en route', body: 'Votre commande a quitté {{pharmacyName}}. Préparez votre code de remise' },
    en: { title: 'Your order is on its way', body: 'Your order has left {{pharmacyName}}. Have your handover code ready' },
  },
  'rx_journey.delivered': {
    ar: { title: 'تم التسليم', body: 'تم تسليم طلبك {{number}}' },
    fr: { title: 'Commande livrée', body: 'Votre commande {{number}} a été livrée' },
    en: { title: 'Order delivered', body: 'Your order {{number}} was delivered' },
  },
  'rx_journey.delivery_failed': {
    ar: { title: 'تعذر التسليم', body: 'تعذر تسليم طلبك {{number}}. ستتصل بك صيدلية {{pharmacyName}}' },
    fr: { title: 'Livraison impossible', body: "Votre commande {{number}} n'a pas pu être livrée. {{pharmacyName}} va vous contacter" },
    en: { title: 'Delivery failed', body: 'Your order {{number}} could not be delivered. {{pharmacyName}} will contact you' },
  },
  'rx_journey.reminders_created': {
    ar: { title: 'تم إنشاء تذكيرات الأدوية', body: 'أنشأنا {{count}} تذكير لأدويتك. يرجى التحقق منها' },
    fr: { title: 'Rappels de médicaments créés', body: '{{count}} rappel(s) créé(s) pour vos médicaments. Vérifiez-les' },
    en: { title: 'Medication reminders created', body: '{{count}} reminder(s) were created for your medications. Please check them' },
  },

  'cash.variance': {
    ar: {
      title: 'فارق في الصندوق',
      body: 'تم إغلاق الصندوق {{sessionNumber}} بفارق قدره {{variance}} دج',
    },
    fr: {
      title: 'Écart de caisse',
      body: 'La caisse {{sessionNumber}} a été clôturée avec un écart de {{variance}} DA',
    },
    en: {
      title: 'Cash difference',
      body: 'Cash session {{sessionNumber}} was closed with a difference of {{variance}} DA',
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

  // ==================== Billing / stay (patient) ====================
  'billing.invoice.finalized': {
    ar: { title: 'فاتورتك جاهزة', body: 'فاتورة بمبلغ {{invoiceAmount}} دج متاحة في حسابك.' },
    fr: { title: 'Votre facture est disponible', body: 'Une facture de {{invoiceAmount}} DA est disponible dans votre espace.' },
    en: { title: 'Your invoice is ready', body: 'An invoice of {{invoiceAmount}} DZD is available in your account.' },
  },
  'billing.payment.confirmed': {
    ar: { title: 'تم تأكيد الدفع', body: 'تم تسجيل دفعة بمبلغ {{invoiceAmount}} دج.' },
    fr: { title: 'Paiement confirmé', body: 'Un paiement de {{invoiceAmount}} DA a été enregistré.' },
    en: { title: 'Payment confirmed', body: 'A payment of {{invoiceAmount}} DZD was recorded.' },
  },
  'inpatient.admission.confirmed': {
    ar: { title: 'تم تأكيد الدخول إلى المستشفى', body: 'الغرفة {{roomNumber}}، السرير {{bedNumber}}.' },
    fr: { title: 'Admission confirmée', body: 'Chambre {{roomNumber}}, lit {{bedNumber}}.' },
    en: { title: 'Admission confirmed', body: 'Room {{roomNumber}}, bed {{bedNumber}}.' },
  },
  'inpatient.discharge.ready': {
    ar: { title: 'الخروج من المستشفى جاهز', body: 'يمكنك مغادرة الغرفة {{roomNumber}}. راجع الاستقبال لإتمام الإجراءات.' },
    fr: { title: 'Votre sortie est prête', body: "Vous pouvez quitter la chambre {{roomNumber}}. Passez à l'accueil pour finaliser." },
    en: { title: 'Your discharge is ready', body: 'You can leave room {{roomNumber}}. Please stop at the front desk.' },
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

  // Subject is ours (blood type + wilaya): the requester's own text only goes in the body.
  'community.blood.nearby': {
    ar: {
      title: 'نداء تبرع بالدم {{bloodType}} — {{wilaya}}',
      body: 'مريض قريب منك يحتاج إلى دم {{bloodType}}، وفصيلتك متوافقة. {{requestTitle}} — {{requestDescription}}',
    },
    fr: {
      title: 'Besoin de sang {{bloodType}} — {{wilaya}}',
      body: 'Un patient près de chez vous a besoin de sang {{bloodType}} et votre groupe est compatible. {{requestTitle}} — {{requestDescription}}',
    },
    en: {
      title: 'Blood needed: {{bloodType}} — {{wilaya}}',
      body: 'A patient near you needs {{bloodType}} blood and your type is compatible. {{requestTitle}} — {{requestDescription}}',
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
  // ==================== Orders (doctor / staff) ====================
  'order.submitted': {
    ar: { title: "طلب جديد", body: "طلب جديد للمريض {{patientName}} (رقم {{accessionNumber}})." },
    fr: { title: "Nouvelle demande", body: "Nouvelle demande pour {{patientName}} (n° {{accessionNumber}})." },
    en: { title: "New request", body: "New request for {{patientName}} (no. {{accessionNumber}})." },
  },
  'order.submitted_urgent': {
    ar: { title: "طلب مستعجل", body: "طلب مستعجل للمريض {{patientName}} (رقم {{accessionNumber}})." },
    fr: { title: "Demande urgente", body: "Demande urgente pour {{patientName}} (n° {{accessionNumber}})." },
    en: { title: "Urgent request", body: "Urgent request for {{patientName}} (no. {{accessionNumber}})." },
  },
  'order.received': {
    ar: { title: "تم استلام الطلب", body: "تم استلام طلب {{patientName}} (رقم {{accessionNumber}})." },
    fr: { title: "Demande reçue", body: "La demande de {{patientName}} a été reçue (n° {{accessionNumber}})." },
    en: { title: "Request received", body: "The request for {{patientName}} was received (no. {{accessionNumber}})." },
  },
  'order.in_progress': {
    ar: { title: "الفحص جارٍ", body: "فحص {{patientName}} قيد الإنجاز (رقم {{accessionNumber}})." },
    fr: { title: "Examen en cours", body: "L'examen de {{patientName}} est en cours (n° {{accessionNumber}})." },
    en: { title: "Exam in progress", body: "The exam for {{patientName}} is in progress (no. {{accessionNumber}})." },
  },
  'order.result_ready': {
    ar: { title: "النتيجة جاهزة", body: "نتيجة {{patientName}} جاهزة (رقم {{accessionNumber}})." },
    fr: { title: "Résultat disponible", body: "Le résultat de {{patientName}} est disponible (n° {{accessionNumber}})." },
    en: { title: "Result ready", body: "The result for {{patientName}} is ready (no. {{accessionNumber}})." },
  },
  'order.images_ready': {
    ar: { title: "الصور متاحة", body: "صور {{patientName}} متاحة (رقم {{accessionNumber}})، دون تقرير." },
    fr: { title: "Images disponibles", body: "Les images de {{patientName}} sont disponibles (n° {{accessionNumber}}), sans compte rendu." },
    en: { title: "Images available", body: "The images for {{patientName}} are available (no. {{accessionNumber}}), without a report." },
  },
  'order.redo_requested': {
    ar: { title: "طلب إعادة فحص", body: "يطلب الطبيب إعادة فحص {{patientName}} (رقم {{firstAccessionNumber}}). السبب: {{reason}}" },
    fr: { title: "Examen à refaire", body: "Le médecin demande de refaire l'examen de {{patientName}} (n° {{firstAccessionNumber}}). Motif : {{reason}}" },
    en: { title: "Exam to redo", body: "The doctor asks to redo the exam of {{patientName}} (no. {{firstAccessionNumber}}). Reason: {{reason}}" },
  },
  'order.redo_planned': {
    ar: { title: "سيُعاد الفحص", body: "سيُعاد فحص {{patientName}} (رقم {{firstAccessionNumber}}). السبب: {{reason}}. تبقى النتيجة الأولى متاحة." },
    fr: { title: "L'examen va être refait", body: "L'examen de {{patientName}} (n° {{firstAccessionNumber}}) va être refait. Motif : {{reason}}. Le premier résultat reste disponible." },
    en: { title: "The exam will be redone", body: "The exam of {{patientName}} (no. {{firstAccessionNumber}}) will be redone. Reason: {{reason}}. The first result stays available." },
  },
  'order.redo_images': {
    ar: { title: "أُعيد الفحص", body: "أُعيد فحص {{patientName}} (رقم {{firstAccessionNumber}}). ستصلك النتيجة الجديدة، وتبقى الأولى متاحة." },
    fr: { title: "Examen refait", body: "L'examen de {{patientName}} (n° {{firstAccessionNumber}}) a été refait. Le nouveau résultat vous sera envoyé, le premier reste disponible." },
    en: { title: "Exam redone", body: "The exam of {{patientName}} (no. {{firstAccessionNumber}}) was redone. The new result will be sent to you, the first one stays available." },
  },
  'order.images_pending': {
    ar: { title: "وصلت صور جديدة", body: "وصلت صور جديدة لفحص أُرسل من قبل: {{patientName}} (رقم {{accessionNumber}}). حدّد ما يجب فعله بها." },
    fr: { title: "Nouvelles images reçues", body: "De nouvelles images sont arrivées pour un examen déjà envoyé : {{patientName}} (n° {{accessionNumber}}). Indiquez quoi en faire." },
    en: { title: "New images received", body: "New images arrived for an exam already sent: {{patientName}} (no. {{accessionNumber}}). Choose what to do with them." },
  },
  'order.images_added': {
    ar: { title: "صور إضافية", body: "أُضيفت صور إلى فحص {{patientName}} (رقم {{accessionNumber}})." },
    fr: { title: "Images supplémentaires", body: "Des images ont été ajoutées à l'examen de {{patientName}} (n° {{accessionNumber}})." },
    en: { title: "Extra images", body: "Images were added to the exam of {{patientName}} (no. {{accessionNumber}})." },
  },
  'order.critical_finding': {
    ar: { title: "⚠ نتيجة حرجة", body: "نتيجة حرجة للمريض {{patientName}} (رقم {{accessionNumber}}): يرجى الاطلاع فورًا." },
    fr: { title: "⚠ Résultat critique", body: "Résultat critique pour {{patientName}} (n° {{accessionNumber}}) : à consulter sans délai." },
    en: { title: "⚠ Critical result", body: "Critical result for {{patientName}} (no. {{accessionNumber}}): please review now." },
  },
  'order.critical_finding_alert': {
    ar: { title: "⚠ نتيجة حرجة في الأشعة", body: "نتيجة حرجة في أشعة {{patientName}} (رقم {{accessionNumber}}): يرجى الاطلاع فورًا." },
    fr: { title: "⚠ Découverte critique en imagerie", body: "Découverte critique sur l'imagerie de {{patientName}} (n° {{accessionNumber}}) : à consulter sans délai." },
    en: { title: "⚠ Critical imaging finding", body: "Critical finding on the imaging for {{patientName}} (no. {{accessionNumber}}): please review now." },
  },
  'order.rejected': {
    ar: { title: "تم رفض الطلب", body: "رُفض طلب {{patientName}} (رقم {{accessionNumber}})." },
    fr: { title: "Demande refusée", body: "La demande de {{patientName}} a été refusée (n° {{accessionNumber}})." },
    en: { title: "Request rejected", body: "The request for {{patientName}} was rejected (no. {{accessionNumber}})." },
  },
  'order.cancelled': {
    ar: { title: "تم إلغاء الطلب", body: "أُلغي طلب {{patientName}} (رقم {{accessionNumber}})." },
    fr: { title: "Demande annulée", body: "La demande de {{patientName}} a été annulée (n° {{accessionNumber}})." },
    en: { title: "Request cancelled", body: "The request for {{patientName}} was cancelled (no. {{accessionNumber}})." },
  },
  'order.patient_upload_completed': {
    ar: { title: "تم استلام المستند", body: "أرسل {{patientName}} المستند المطلوب (رقم {{accessionNumber}})." },
    fr: { title: "Document reçu", body: "{{patientName}} a envoyé le document demandé (n° {{accessionNumber}})." },
    en: { title: "Document received", body: "{{patientName}} sent the requested document (no. {{accessionNumber}})." },
  },
  // ==================== Subscription (platform) ====================
  'subscription.expiry.warning': {
    ar: {
      title: 'اشتراكك ينتهي قريبًا',
      body: 'ينتهي اشتراك {{planName}} خلال {{daysLeft}} يوم. جدّد الآن لتفادي توقف الخدمة.',
    },
    fr: {
      title: 'Votre abonnement expire bientôt',
      body: "Votre abonnement {{planName}} expire dans {{daysLeft}} jour(s). Renouvelez-le pour éviter toute interruption.",
    },
    en: {
      title: 'Your subscription ends soon',
      body: 'Your {{planName}} subscription ends in {{daysLeft}} day(s). Renew now to avoid any interruption.',
    },
  },
  'subscription.expired': {
    ar: {
      title: 'انتهى اشتراكك',
      body: 'انتهى اشتراك {{clinicName}}. جدّد اشتراكك لاستعادة الوصول.',
    },
    fr: {
      title: 'Abonnement expiré',
      body: "L'abonnement de {{clinicName}} a expiré. Renouvelez-le pour retrouver l'accès.",
    },
    en: {
      title: 'Subscription expired',
      body: "{{clinicName}}'s subscription has expired. Renew it to restore access.",
    },
  },
  'subscription.renewed': {
    ar: {
      title: 'تم تجديد الاشتراك',
      body: 'تم تأكيد الدفع. اشتراك {{clinicName}} ساري حتى {{endDate}}.',
    },
    fr: {
      title: 'Abonnement renouvelé',
      body: "Paiement confirmé. L'abonnement de {{clinicName}} est actif jusqu'au {{endDate}}.",
    },
    en: {
      title: 'Subscription renewed',
      body: "Payment confirmed. {{clinicName}}'s subscription is active until {{endDate}}.",
    },
  },
  'subscription.renewal.rejected': {
    ar: {
      title: 'تعذّر تأكيد طلب التجديد',
      body: 'لم يتم قبول طلب تجديد اشتراك {{clinicName}}: {{reason}}',
    },
    fr: {
      title: 'Demande de renouvellement refusée',
      body: "La demande de renouvellement de {{clinicName}} n'a pas été validée : {{reason}}",
    },
    en: {
      title: 'Renewal request declined',
      body: "{{clinicName}}'s renewal request was not confirmed: {{reason}}",
    },
  },

  // ==================== Platform admin alerts ====================
  'admin.application_submitted': {
    ar: { title: 'طلب انضمام جديد', body: '{{clinicName}} أرسل طلب انضمام.' },
    fr: { title: "Nouvelle demande d'adhésion", body: "{{clinicName}} a envoyé une demande d'adhésion." },
    en: { title: 'New join application', body: '{{clinicName}} sent a join application.' },
  },
  'admin.renewal_requested': {
    ar: { title: 'طلب تجديد اشتراك', body: '{{clinicName}} طلب تجديد اشتراكه لمدة {{months}} شهر.' },
    fr: { title: 'Demande de renouvellement', body: '{{clinicName}} demande un renouvellement de {{months}} mois.' },
    en: { title: 'Renewal request', body: '{{clinicName}} asked to renew for {{months}} month(s).' },
  },
};
