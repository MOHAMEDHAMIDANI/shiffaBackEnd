import { NotificationGateway } from '../notification.gateway';
import { patientNotificationRecipients } from 'src/patient/patient-recipients';
import { links, portalOfRole, subjectIdOf } from '../notification-links';
import { PatientEntity } from 'src/patient/entity/patient.entity';
// Clean import section
import { Injectable, Logger, Inject } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { NotificationOrchestrator } from '../services/notification-orchestrator.service';
import { NotificationTemplateService } from '../services/notification-template.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull } from 'typeorm';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  NotificationChannel,
  notification_category,
  notification_priority,
  role_type,
  staff_status,
} from 'src/common/enum/all.enum';
import {
  AppointmentNotificationPayload,
  QueueNotificationPayload,
  PrescriptionNotificationPayload,
  ChatNotificationPayload,
  ClinicNotificationPayload,
  DocumentNotificationPayload,
  DoctorNotificationPayload,
  VideoNotificationPayload,
  StockNotificationPayload,
  SecurityNotificationPayload,
  BillingNotificationPayload,
  InpatientNotificationPayload,
  SubscriptionNotificationPayload,
  NotificationEvent,
  EVENT_CATEGORY_MAP,
  NOTIFICATION_EVENTS,
} from '../events/notification-events';
import { QueueSessionEntity } from 'src/clinic_queue/entity/queue_session.entity';
import { QueueRepository } from 'src/clinic_queue/clinic_queue.repository';
import { ClinicStaffEntity } from 'src/clinic_staff/entity/clinic_staff.entity';

@Injectable()
export class NotificationListener {
  private readonly logger = new Logger(NotificationListener.name);

  constructor(
    private readonly orchestrator: NotificationOrchestrator,
    private readonly templateService: NotificationTemplateService,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(ClinicStaffEntity)
    private readonly clinicStaffRepo: Repository<ClinicStaffEntity>,
    @Inject(QueueRepository)
    private readonly queueRepo: QueueRepository,
    private readonly gateway: NotificationGateway,
  ) {}

  /**
   * `admin.refresh` { kind } — something in the admin portal changed (an application was
   * sent / approved / rejected, a renewal request…): open admin pages reload live.
   */
  @OnEvent('admin.refresh')
  handleAdminRefresh(event: { kind: string; id?: string }) {
    this.gateway.emitToAdmins('admin:changed', { kind: event?.kind ?? 'unknown', id: event?.id ?? null });
  }

  // ==================== Queue: Ticket Added (Notify Doctor) ====================
  @OnEvent('queue:ticketAdded')
  async handleQueueTicketAdded(event: any) {
    // event: { sessionId, branchId, ticketId, ticketDisplay, position, patientName }
    this.logger.log(
      `[handleQueueTicketAdded] Received event: ${JSON.stringify(event)}`,
    );
    if (!event?.sessionId) {
      this.logger.warn('[handleQueueTicketAdded] No sessionId in event');
      return;
    }
    // Get the session with doctor (and doctor.user)
    const session: QueueSessionEntity | null = await this.queueRepo.getSession(
      event.sessionId,
    );
    this.logger.log(
      `[handleQueueTicketAdded] Session fetch result: ${session ? 'found' : 'NOT found'}`,
    );
    if (!session) return;
    // 1. Notify the doctor (doctor sessions only: a department room, e.g. a
    //    radiology scanner, has no doctor; its patient is still notified below).
    const notifyDoctor = async () => {
      if (!session.doctor.userId) {
        this.logger.warn(
          `[handleQueueTicketAdded] Doctor relation has no userId. Doctor: ${JSON.stringify(session.doctor)}`,
        );
        return;
      }
      // Get the doctor user (by userId from doctor relation)
      const doctorUser = await this.userRepo.findOne({
        where: { id: session.doctor.userId },
        select: ['id', 'preferredLanguage', 'email', 'phoneNumber'],
      });
      this.logger.log(
        `[handleQueueTicketAdded] Doctor user lookup for userId=${session.doctor.userId}: ${doctorUser ? 'found' : 'NOT found'}`,
      );
      if (!doctorUser) return;
      // Force French for doctor notification
      const lang = 'fr';
      const { title, body } = this.templateService.render(
        'queue.ticket.added',
        lang,
        {
          ticketNumber: event.ticketDisplay,
          position: event.position,
          patientName: event.patientName,
        },
      );
      this.logger.log(
        `[handleQueueTicketAdded] Dispatching notification to doctorUser.id=${doctorUser.id}`,
      );
      await this.orchestrator.dispatch({
        type: 'queue.ticket.added',
        category: notification_category.QUEUE_CALLED,
        recipientIds: [doctorUser.id],
        channels: [NotificationChannel.IN_APP],
        title,
        message: body,
        data: {
          ticketId: event.ticketId,
          sessionId: event.sessionId,
          branchId: event.branchId,
          email: doctorUser.email,
          phoneNumber: doctorUser.phoneNumber,
        },
        groupKey: `queue:${event.sessionId}:ticketAdded`,
        priority: notification_priority.NORMAL,
      });
      this.logger.log(
        `[handleQueueTicketAdded] Notification dispatch complete for doctorUser.id=${doctorUser.id}`,
      );
    };
    if (session.doctor) await notifyDoctor();

    // 2. Notify Patient if registered
    const ticket = await this.queueRepo.getTicket(event.ticketId);
    // The doctor in their own queue: one notification, not two.
    if (ticket && ticket.userId && ticket.userId !== session.doctor?.userId) {
      const patientUser = await this.userRepo.findOne({
        where: { id: ticket.userId },
        select: ['id', 'email', 'phoneNumber', 'preferredLanguage'],
      });
      if (patientUser) {
        const lang = patientUser.preferredLanguage || 'fr';
        // You can use a generic title/body or a specific template if available
        // Let's use generic text for now to avoid template missing errors, or use 'queue.turn.approaching'
        this.logger.log(
          `[handleQueueTicketAdded] Dispatching notification to patientUser.id=${patientUser.id}`,
        );
        await this.orchestrator.dispatch({
          type: 'queue.ticket.added.patient',
          category: notification_category.QUEUE_CALLED,
          recipientIds: [patientUser.id],
          channels: [NotificationChannel.IN_APP],
          title:
            lang === 'fr'
              ? "Rejoint la file d'attente"
              : lang === 'ar'
                ? 'انضممت إلى طابور الانتظار'
                : 'Joined Queue',
          message:
            lang === 'fr'
              ? `Votre ticket est le ${event.ticketDisplay}. Position actuelle: ${event.position}`
              : lang === 'ar'
                ? `تذكرتك هي ${event.ticketDisplay}. المركز الحالي: ${event.position}`
                : `Your ticket is ${event.ticketDisplay}. Current position: ${event.position}`,
          data: {
            ticketId: event.ticketId,
            sessionId: event.sessionId,
            branchId: event.branchId,
          },
          groupKey: `queue:${event.sessionId}:ticketAddedPatient`,
          priority: notification_priority.NORMAL,
        });
      }
    }
  }

  // ==================== Appointments ====================

  @OnEvent('appointment.*')
  async handleAppointmentEvent(event: AppointmentNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(
      `[APPT-NOTIF] Handling ${event.eventName} for appointmentId=${event.appointmentId}`,
    );

    const recipientIds = await this.resolveAppointmentRecipients(event);
    this.logger.debug(
      `[APPT-NOTIF] Recipients resolved: ${recipientIds.join(', ')}`,
    );

    // Where each reader opens it: doctor / staff agenda on that day, or the patient's facility page.
    const [appt] = event.appointmentId
      ? await this.userRepo.manager
          .query(
            `SELECT COALESCE(s.branch_id, a.clinic_id) AS facility_id, to_char(d.date, 'YYYY-MM-DD') AS day, a.doctor_id
               FROM appointment a
               LEFT JOIN appointment_slot s ON s.id = a.slot_id
               LEFT JOIN appointment_day d ON d.id = s.appointment_day_id
              WHERE a.id = $1`,
            [event.appointmentId],
          )
          .catch(() => [])
      : [];
    const staffIds = new Set(await this.appointmentStaffIds(event));
    const linkFor = (recipientId: string): string | null => {
      if (!event.appointmentId) return null;
      const opts = {
        date: appt?.day ?? null,
        clinicId: appt?.facility_id ?? event.branchId ?? event.clinicId ?? null,
        doctorId: appt?.doctor_id ?? null,
      };
      if (recipientId === event.doctorId) return links.appointment('Doctor', event.appointmentId, opts);
      if (staffIds.has(recipientId) && recipientId !== event.patientId) return links.appointment('Clinic', event.appointmentId, opts);
      return links.appointment('User', event.appointmentId, opts);
    };

    for (const recipientId of recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email', 'phoneNumber', 'role'],
      });

      if (!user) {
        this.logger.warn(
          `[APPT-NOTIF] No user found for recipientId=${recipientId}`,
        );
        continue;
      }

      // Force French for doctors
      const lang =
        user.role === 'DOCTOR' ? 'fr' : user.preferredLanguage || 'ar';
      this.logger.debug(
        `[APPT-NOTIF] Rendering template for userId=${user.id}, lang=${lang}`,
      );
      const { title, body } = this.templateService.render(
        event.eventName,
        lang,
        event.context,
      );
      const category =
        EVENT_CATEGORY_MAP[event.eventName] ||
        notification_category.GENERAL_ALERT;

      this.logger.debug(
        `[APPT-NOTIF] Dispatching notification to userId=${user.id}, title=${title}`,
      );
      await this.orchestrator.dispatch({
        type: event.eventName,
        category,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: {
          ...event.data,
          appointmentId: event.appointmentId,
          ...(event.data?.link ? {} : { link: linkFor(recipientId) }),
          email: user.email,
          phoneNumber: user.phoneNumber,
        },
        groupKey: `appointment:${event.appointmentId}:${event.eventName}`,
        priority: this.getAppointmentPriority(event.eventName),
      });
    }
  }

  private async resolveAppointmentRecipients(
    event: AppointmentNotificationPayload,
  ): Promise<string[]> {
    const recipients: string[] = [];
    if (event.patientId) recipients.push(event.patientId);
    if (event.doctorId) recipients.push(event.doctorId);
    // Family: a child / parent without an account is followed by guardians,
    // and delegates may ask for a copy.
    recipients.push(...(await this.familyRecipientsFor('appointment', event.appointmentId)));

    recipients.push(...(await this.appointmentStaffIds(event)));

    return [...new Set(recipients)]; // deduplicate
  }

  /** Facility staff told about an appointment (not for confirmations). */
  private async appointmentStaffIds(event: AppointmentNotificationPayload): Promise<string[]> {
    const recipients: string[] = [];
    // Do not notify all clinic staff for confirmations (unless they are the doctor)
    if (event.clinicId && event.eventName !== 'appointment.confirmed') {
      try {
        const whereClause: any = [
          {
            clinicId: event.clinicId,
            status: staff_status.ACTIVE,
            branchId: IsNull(),
          },
        ];

        if (event.branchId) {
          whereClause.push({
            clinicId: event.clinicId,
            status: staff_status.ACTIVE,
            branchId: event.branchId,
          });
        }

        const staffMembers = await this.clinicStaffRepo.find({
          where: whereClause,
          select: ['userId'],
        });
        recipients.push(...staffMembers.map((s) => s.userId));
      } catch (err) {
        this.logger.warn(
          `Failed to resolve clinic staff for appointment notification: ${err.message}`,
        );
      }
    }

    return [...new Set(recipients)]; // deduplicate
  }

  private getAppointmentPriority(eventName: string): notification_priority {
    switch (eventName) {
      case 'appointment.cancelled':
      case 'appointment.rescheduled':
      case 'appointment.reminder':
        return notification_priority.HIGH;
      case 'appointment.completed':
        return notification_priority.LOW;
      default:
        return notification_priority.NORMAL;
    }
  }

  // ==================== Queue ====================

  /**
   * Accounts to tell about a patient's appointment / ticket besides the
   * patient's own account: guardians (patient without account) and delegates
   * who asked for a copy. See src/patient/patient-recipients.ts.
   */
  private async familyRecipientsFor(table: 'appointment' | 'queue_ticket', id?: string | null): Promise<string[]> {
    if (!id) return [];
    try {
      const [row] = await this.userRepo.manager.query(`SELECT patient_id FROM "${table}" WHERE id = $1`, [id]);
      return row?.patient_id ? await patientNotificationRecipients(this.userRepo.manager, row.patient_id) : [];
    } catch {
      return [];
    }
  }

  /** Queue SMS / in-app for the family of a ticket holder without an account. */
  private async notifyTicketFamily(event: QueueNotificationPayload, type: string, category: notification_category, priority: notification_priority) {
    const family = (await this.familyRecipientsFor('queue_ticket', (event as any).ticketId)).filter((id) => id !== event.patientId);
    for (const recipientId of family) {
      const user = await this.userRepo.findOne({ where: { id: recipientId }, select: ['id', 'preferredLanguage', 'email', 'phoneNumber'] });
      if (!user) continue;
      const { title, body } = this.templateService.render(type, user.preferredLanguage || 'ar', event.context);
      await this.orchestrator.dispatch({
        type,
        category,
        recipientIds: [recipientId],
        channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
        title,
        message: body,
        data: { ...event.data, email: user.email, phoneNumber: user.phoneNumber },
        groupKey: `queue:${(event as any).ticketId}:${type}:${recipientId}`,
        priority,
      });
    }
  }

  @OnEvent('queue.ticket.called')
  async handleTicketCalled(event: QueueNotificationPayload) {
    await this.notifyTicketFamily(event, 'queue.ticket.called', notification_category.QUEUE_CALLED, notification_priority.URGENT);
    if (!event?.patientId) return;
    this.logger.debug(
      `Handling queue.ticket.called for user ${event.patientId}`,
    );

    const user = await this.userRepo.findOne({
      where: { id: event.patientId },
      select: ['id', 'preferredLanguage', 'email', 'phoneNumber'],
    });

    if (!user) return;

    const lang = user.preferredLanguage || 'ar';
    const { title, body } = this.templateService.render(
      'queue.ticket.called',
      lang,
      event.context,
    );

    await this.orchestrator.dispatch({
      type: 'queue.ticket.called',
      category: notification_category.QUEUE_CALLED,
      recipientIds: [event.patientId],
      channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
      title,
      message: body,
      data: {
        ...event.data,
        ...(event.ticketId ? { link: links.ticket(event.ticketId) } : {}),
        email: user.email,
        phoneNumber: user.phoneNumber,
      },
      groupKey: `queue:${event.ticketId}:called`,
      priority: notification_priority.URGENT,
    });
  }

  @OnEvent('queue.ticket.service.started')
  async handleServiceStarted(event: QueueNotificationPayload) {
    if (!event?.patientId) return;
    this.logger.debug(
      `Handling queue.ticket.service.started for user ${event.patientId}`,
    );

    const user = await this.userRepo.findOne({
      where: { id: event.patientId },
      select: ['id', 'preferredLanguage', 'email', 'phoneNumber'],
    });

    if (!user) return;

    const lang = user.preferredLanguage || 'ar';
    const { title, body } = this.templateService.render(
      'queue.ticket.service.started',
      lang,
      event.context,
    );

    await this.orchestrator.dispatch({
      type: 'queue.ticket.service.started',
      category: notification_category.QUEUE_IN_PROGRESS,
      recipientIds: [event.patientId],
      channels: [NotificationChannel.IN_APP],
      title,
      message: body,
      data: { ...event.data, ...(event.ticketId ? { link: links.ticket(event.ticketId) } : {}) },
      groupKey: `queue:${event.ticketId}:service-started`,
      priority: notification_priority.NORMAL,
    });
  }

  /** "You're next" and "your ticket was cancelled": to the ticket holder, opening the ticket. */
  @OnEvent('queue.turn.approaching')
  async handleTurnApproaching(event: QueueNotificationPayload) {
    await this.notifyTicketHolder(event, 'queue.turn.approaching', notification_category.QUEUE_TURN_APPROACHING, notification_priority.HIGH);
  }

  @OnEvent('queue.ticket.cancelled')
  async handleTicketCancelled(event: QueueNotificationPayload) {
    await this.notifyTicketHolder(event, 'queue.ticket.cancelled', notification_category.QUEUE_TICKET_CANCELLED, notification_priority.HIGH);
  }

  private async notifyTicketHolder(
    event: QueueNotificationPayload,
    type: string,
    category: notification_category,
    priority: notification_priority,
  ) {
    if (!event?.patientId) return;
    const user = await this.userRepo.findOne({
      where: { id: event.patientId },
      select: ['id', 'preferredLanguage'],
    });
    if (!user) return;
    const { title, body } = this.templateService.render(type, user.preferredLanguage || 'ar', event.context);
    await this.orchestrator.dispatch({
      type,
      category,
      recipientIds: [event.patientId],
      channels: [NotificationChannel.IN_APP],
      title,
      message: body,
      data: { ...event.data, ...(event.ticketId ? { link: links.ticket(event.ticketId) } : {}) },
      groupKey: `queue:${event.ticketId}:${type}`,
      priority,
    });
  }

  // ==================== Prescriptions ====================

  @OnEvent('prescription.*')
  async handlePrescriptionEvent(event: PrescriptionNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    const recipientIds = [event.patientId];
    if (event.doctorId) recipientIds.push(event.doctorId);

    const [rx] = event.prescriptionId
      ? await this.userRepo.manager
          .query(`SELECT patient_id FROM prescription WHERE id = $1`, [event.prescriptionId])
          .catch(() => [])
      : [];

    for (const recipientId of [...new Set(recipientIds)]) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email', 'phoneNumber'],
      });

      if (!user) continue;

      const lang = user.preferredLanguage || 'ar';
      const { title, body } = this.templateService.render(
        event.eventName,
        lang,
        event.context,
      );
      const category =
        EVENT_CATEGORY_MAP[event.eventName] ||
        notification_category.GENERAL_ALERT;

      await this.orchestrator.dispatch({
        type: event.eventName,
        category,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: {
          ...event.data,
          ...(event.data?.link || !event.prescriptionId
            ? {}
            : {
                link:
                  recipientId === event.doctorId && rx?.patient_id
                    ? links.doctorPrescription(rx.patient_id)
                    : links.patientPrescription(event.prescriptionId),
              }),
          email: user.email,
          phoneNumber: user.phoneNumber,
        },
        groupKey: `prescription:${event.prescriptionId}:${event.eventName}`,
      });
    }
  }

  // ==================== Chat ====================

  @OnEvent('chat.**')
  async handleChatEvent(event: ChatNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    for (const recipientId of event.recipientIds) {
      // Skip the sender
      if (recipientId === event.senderId) continue;

      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'role'],
      });

      if (!user) continue;

      const lang = user.preferredLanguage || 'ar';
      const { title, body } = this.templateService.render(
        event.eventName,
        lang,
        event.context,
      );
      const category =
        EVENT_CATEGORY_MAP[event.eventName] ||
        notification_category.NEW_MESSAGE;
      const link = event.conversationId
        ? links.conversation(portalOfRole(user.role), event.conversationId)
        : null;

      await this.orchestrator.dispatch({
        type: event.eventName,
        category,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: { ...event.data, conversationId: event.conversationId, ...(link ? { link } : {}) },
        groupKey: `chat:${event.conversationId}:${recipientId}`,
      });
    }
  }

  // ==================== Clinic ====================

  @OnEvent('clinic.**')
  async handleClinicEvent(event: ClinicNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage'],
      });

      if (!user) continue;

      const lang = user.preferredLanguage || 'fr';
      const { title, body } = this.templateService.render(
        event.eventName,
        lang,
        event.context,
      );
      const category =
        EVENT_CATEGORY_MAP[event.eventName] ||
        notification_category.CLINIC_ANNOUNCEMENT;

      await this.orchestrator.dispatch({
        type: event.eventName,
        category,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: {
          ...event.data,
          // Join requests: the doctor answers in their portal, the facility sees the answer in its own.
          ...(event.data?.link
            ? {}
            : event.eventName === 'clinic.join.requested'
              ? { link: '/invitations' }
              : event.eventName.startsWith('clinic.join.')
                ? { link: links.facilityDoctors(null, 'pending') }
                : {}),
        },
        groupKey: `clinic:${event.clinicId}:${event.eventName}:${(event as any).requestId ?? ''}`,
      });
    }
  }

  // ==================== Documents ====================

  @OnEvent('document.*')
  async handleDocumentEvent(event: DocumentNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email'],
      });

      if (!user) continue;

      const lang = user.preferredLanguage || 'ar';
      const { title, body } = this.templateService.render(
        event.eventName,
        lang,
        event.context,
      );
      const category =
        EVENT_CATEGORY_MAP[event.eventName] ||
        notification_category.DOCUMENT_SHARED;

      await this.orchestrator.dispatch({
        type: event.eventName,
        category,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: {
          ...event.data,
          email: user.email,
        },
        groupKey: `document:${event.documentId}:${event.eventName}`,
      });
    }
  }

  // ==================== Referrals ====================

  @OnEvent('referral.*')
  async handleReferralEvent(event: DocumentNotificationPayload & { referralId?: string }) {
    if (!event?.eventName || !event?.channels) return;
    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email'],
      });
      if (!user) continue;
      const { title, body } = this.templateService.render(event.eventName, user.preferredLanguage || 'ar', event.context);
      await this.orchestrator.dispatch({
        type: event.eventName,
        category: notification_category.NEW_PATIENT_ASSIGNED,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: { ...event.data, email: user.email },
        groupKey: `referral:${event.data?.referralId}:${event.eventName}`,
      });
    }
  }

  // ==================== Doctor ====================

  @OnEvent('doctor.*')
  async handleDoctorEvent(event: DoctorNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email', 'phoneNumber'],
      });

      if (!user) continue;

      // Force French for doctor notifications
      const lang = 'fr';
      const { title, body } = this.templateService.render(
        event.eventName,
        lang,
        event.context,
      );
      const category =
        EVENT_CATEGORY_MAP[event.eventName] ||
        notification_category.GENERAL_ALERT;

      await this.orchestrator.dispatch({
        type: event.eventName,
        category,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: {
          ...event.data,
          email: user.email,
          phoneNumber: user.phoneNumber,
        },
        groupKey: `doctor:${event.doctorId}:${event.eventName}`,
      });
    }
  }

  // ==================== Doctor Schedule Changed ====================
  @OnEvent('doctor.schedule.changed')
  async handleDoctorScheduleChanged(event: any) {
    if (!event?.recipientIds?.length) return;
    this.logger.debug(`[Doctor Schedule Changed] Event received: ${JSON.stringify(event)}`);
    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email', 'phoneNumber'],
      });
      if (!user) continue;

      const lang = user.preferredLanguage || 'fr';
      const { title, body } = this.templateService.render(
        'doctor.schedule.changed',
        lang,
        event.context || {},
      );

      await this.orchestrator.dispatch({
        type: 'doctor.schedule.changed',
        category: notification_category.SCHEDULE_CHANGED,
        recipientIds: [recipientId],
        channels: event.channels || [
          NotificationChannel.IN_APP,
          NotificationChannel.EMAIL,
        ],
        title,
        message: body,
        data: {
          ...event.data,
          email: user.email,
          phoneNumber: user.phoneNumber,
        },
        groupKey: `doctor:schedule:${event.doctorId}:${Date.now()}`,
      });
    }
  }

  // ==================== Staff Schedule Changed ====================
  @OnEvent('staff.schedule.changed')
  async handleStaffScheduleChanged(event: any) {
    if (!event?.recipientIds?.length) return;
    this.logger.debug(`[Staff Schedule Changed] Event received: ${JSON.stringify(event)}`);
    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email', 'phoneNumber'],
      });
      if (!user) continue;

      const lang = user.preferredLanguage || 'fr';
      const { title, body } = this.templateService.render(
        'staff.schedule.changed',
        lang,
        event.context || {},
      );

      await this.orchestrator.dispatch({
        type: 'staff.schedule.changed',
        category: notification_category.SCHEDULE_CHANGED,
        recipientIds: [recipientId],
        channels: event.channels || [
          NotificationChannel.IN_APP,
          NotificationChannel.EMAIL,
        ],
        title,
        message: body,
        data: {
          ...event.data,
          email: user.email,
          phoneNumber: user.phoneNumber,
        },
        groupKey: `staff:schedule:${event.staffId}:${Date.now()}`,
      });
    }
  }

  // ==================== Video Consultation ====================

  @OnEvent('video.**')
  async handleVideoEvent(event: VideoNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    const recipientIds = [event.patientId, event.doctorId].filter(Boolean);

    for (const recipientId of [...new Set(recipientIds)]) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'phoneNumber'],
      });

      if (!user) continue;

      const lang = user.preferredLanguage || 'ar';
      const { title, body } = this.templateService.render(
        event.eventName,
        lang,
        event.context,
      );
      const category =
        EVENT_CATEGORY_MAP[event.eventName] ||
        notification_category.VIDEO_CALL_STARTED;

      await this.orchestrator.dispatch({
        type: event.eventName,
        category,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: {
          ...event.data,
          phoneNumber: user.phoneNumber,
        },
        groupKey: `video:${event.consultationId}:${event.eventName}`,
        priority: notification_priority.URGENT,
      });
    }
  }

  // ==================== Stock ====================

  @OnEvent('stock.*')
  async handleStockEvent(event: StockNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email'],
      });

      if (!user) continue;

      const lang = user.preferredLanguage || 'ar';
      const { title, body } = this.templateService.render(
        event.eventName,
        lang,
        event.context,
      );

      await this.orchestrator.dispatch({
        type: event.eventName,
        category: notification_category.STOCK_ALERT,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: {
          ...event.data,
          email: user.email,
        },
        groupKey: `stock:${event.clinicId}:${event.context?.medicationName}`,
      });
    }
  }

  // ==================== Pharmacy cash register ====================

  @OnEvent('cash.*')
  async handleCashEvent(event: StockNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email'],
      });
      if (!user) continue;
      const { title, body } = this.templateService.render(
        event.eventName,
        user.preferredLanguage || 'ar',
        event.context,
      );
      await this.orchestrator.dispatch({
        type: event.eventName,
        category: notification_category.GENERAL_ALERT,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: { ...event.data },
        groupKey: `cash:${event.clinicId}:${(event.data as any)?.sessionId ?? ''}`,
      });
    }
  }

  // ==================== Pharmacy: patient requests (plan step 08) ====================

  @OnEvent('rx_journey.*')
  async handleRxJourneyEvent(event: StockNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    const toPatient = event.eventName !== 'rx_journey.request_new' && event.eventName !== 'rx_journey.request_cancelled';
    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email'],
      });
      if (!user) continue;
      const { title, body } = this.templateService.render(
        event.eventName,
        user.preferredLanguage || 'ar',
        event.context,
      );
      await this.orchestrator.dispatch({
        type: event.eventName,
        category: toPatient ? notification_category.PRESCRIPTION_READY : notification_category.GENERAL_ALERT,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: { ...event.data },
        groupKey: `rx_journey:${(event.data as any)?.requestId ?? (event.data as any)?.prescriptionId ?? ''}:${event.eventName}`,
      });
    }
  }

  // ==================== Security ====================

  @OnEvent('security.**')
  async handleSecurityEvent(event: SecurityNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    const user = await this.userRepo.findOne({
      where: { id: event.userId },
      select: ['id', 'preferredLanguage', 'email'],
    });

    if (!user) return;

    const lang = user.preferredLanguage || 'ar';
    const { title, body } = this.templateService.render(
      event.eventName,
      lang,
      event.context,
    );
    const category =
      EVENT_CATEGORY_MAP[event.eventName] ||
      notification_category.SECURITY_ALERT;

    await this.orchestrator.dispatch({
      type: event.eventName,
      category,
      recipientIds: [event.userId],
      channels: event.channels,
      title,
      message: body,
      data: {
        ...event.data,
        email: user.email,
      },
      groupKey: `security:${event.userId}:${event.eventName}`,
      priority: notification_priority.HIGH,
    });
  }

  // ==================== Billing ====================

  @OnEvent('billing.**')
  async handleBillingEvent(event: BillingNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    // Automatic drafts (visit completed) are not the patient's business until finalized.
    if (!['billing.invoice.finalized', 'billing.payment.confirmed'].includes(event.eventName)) return;
    this.logger.debug(`Handling ${event.eventName}`);

    // patientId is a patient record: tell its account and guardians.
    const recipients = await patientNotificationRecipients(this.userRepo.manager, event.patientId);
    // The patient's facility page is per branch.
    const [inv] = await this.userRepo.manager
      .query(`SELECT COALESCE(branch_id, clinic_id) AS facility_id FROM billing_invoice WHERE id = $1`, [event.invoiceId])
      .catch(() => []);
    const link = links.invoice('User', event.invoiceId, inv?.facility_id ?? (event as any).clinicId ?? null);
    for (const recipientId of recipients) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email', 'phoneNumber'],
      });
      if (!user) continue;

      const { title, body } = this.templateService.render(event.eventName, user.preferredLanguage || 'fr', event.context);
      await this.orchestrator.dispatch({
        type: event.eventName,
        category: EVENT_CATEGORY_MAP[event.eventName] || notification_category.INVOICE_GENERATED,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: {
          ...event.data,
          invoiceId: event.invoiceId,
          link,
          email: user.email,
          phoneNumber: user.phoneNumber,
        },
        groupKey: `billing:${event.invoiceId}:${event.eventName}:${(event.data as any)?.paymentId ?? ''}`,
      });
    }
  }

  // ==================== Inpatient ====================

  @OnEvent('inpatient.**')
  async handleInpatientEvent(event: InpatientNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    if (!['inpatient.admission.confirmed', 'inpatient.discharge.ready'].includes(event.eventName)) return;
    this.logger.debug(`Handling ${event.eventName}`);

    const recipients = await patientNotificationRecipients(this.userRepo.manager, event.patientId);
    const clinicId = (event as any).clinicId as string | undefined;
    for (const recipientId of recipients) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email'],
      });
      if (!user) continue;

      const { title, body } = this.templateService.render(event.eventName, user.preferredLanguage || 'fr', event.context);
      await this.orchestrator.dispatch({
        type: event.eventName,
        category: EVENT_CATEGORY_MAP[event.eventName] || notification_category.ADMISSION_CONFIRMED,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: {
          ...event.data,
          admissionId: event.admissionId,
          ...(clinicId ? { link: `/User/clinic/${clinicId}` } : {}),
          email: user.email,
        },
        groupKey: `inpatient:${event.admissionId}:${event.eventName}`,
        priority: notification_priority.HIGH,
      });
    }
  }

  // ==================== Subscription ====================

  // '**' — event names have three segments (subscription.expiry.warning)
  @OnEvent('subscription.**')
  async handleSubscriptionEvent(event: SubscriptionNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email'],
      });

      if (!user) continue;

      const lang = 'fr'; // Typically owners prefer French / default
      const { title, body } = this.templateService.render(
        event.eventName,
        lang,
        event.context,
      );
      const category =
        EVENT_CATEGORY_MAP[event.eventName] ||
        notification_category.SUBSCRIPTION_EXPIRY_WARNING;

      await this.orchestrator.dispatch({
        type: event.eventName,
        category,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: {
          ...event.data,
          email: user.email,
        },
        groupKey: `subscription:${event.clinicId}:${event.eventName}`,
        priority: notification_priority.URGENT,
      });
    }
  }

  // ==================== Platform admin alerts ====================

  /**
   * `admin.alert` { kind, context } — tells every platform admin about
   * something waiting for them (new join application, renewal request).
   */
  @OnEvent('admin.alert')
  async handleAdminAlert(event: {
    kind: 'application_submitted' | 'renewal_requested';
    context: Record<string, any>;
  }) {
    if (!event?.kind) return;
    this.gateway.emitToAdmins('admin:changed', { kind: event.kind });
    try {
      const admins = await this.userRepo.find({
        where: [
          { role: role_type.ADMIN, isActive: true },
          { role: role_type.SUPER_ADMIN, isActive: true },
        ],
        select: ['id', 'preferredLanguage'],
      });
      if (!admins.length) return;

      const context = { ...event.context };
      if (!context.clinicName && context.clinicId) {
        const [row] = await this.userRepo.manager.query(
          'SELECT name FROM clinic WHERE id = $1',
          [context.clinicId],
        );
        context.clinicName = row?.name ?? '';
      }
      const type = `admin.${event.kind}`;
      for (const admin of admins) {
        const { title, body } = this.templateService.render(
          type,
          admin.preferredLanguage || 'fr',
          context,
        );
        await this.orchestrator.dispatch({
          type,
          category: notification_category.SYSTEM_UPDATE,
          recipientIds: [admin.id],
          channels: [NotificationChannel.IN_APP],
          title,
          message: body,
          data: {
            link:
              event.kind === 'renewal_requested'
                ? '/Admin/Renewals'
                : '/Admin/Applications',
          },
          groupKey: `admin:${type}`,
          priority: notification_priority.NORMAL,
        });
      }
    } catch (e) {
      this.logger.warn(`admin.alert failed: ${(e as Error).message}`);
    }
  }

  // ==================== Service Requests / Tasks ====================

  @OnEvent('service-request.*')
  async handleServiceRequestEvent(event: any) {
    if (!event?.eventName) return;
    this.logger.debug(`Handling ${event.eventName}`);

    // Resolve recipients based on systemRoles (or legacy notifiedRoles) and assigneeId
    let recipientIds: string[] = [];

    if (event.assigneeId) {
      recipientIds.push(event.assigneeId);
    }

    // Read from systemRoles (current) or notifiedRoles (legacy fallback)
    const systemRoles = event.systemRoles?.length
      ? event.systemRoles
      : event.notifiedRoles || [];
    const customRoleIds = event.customRoleIds || [];

    // Scope role lookup to staff within the specific branch (fall back to clinic if no branch)
    if (
      (systemRoles.length > 0 || customRoleIds.length > 0) &&
      event.clinicId
    ) {
      const qb = this.clinicStaffRepo
        .createQueryBuilder('staff')
        .where('staff.clinicId = :clinicId', { clinicId: event.clinicId })
        .andWhere('staff.status = :status', { status: 'ACTIVE' });

      // Build the role condition
      const roleConditions = [];
      const roleParams: any = {};

      if (systemRoles.length > 0) {
        roleConditions.push('staff.role IN (:...systemRoles)');
        roleParams.systemRoles = systemRoles;
      }

      if (customRoleIds.length > 0) {
        roleConditions.push('staff.customRoleId IN (:...customRoleIds)');
        roleParams.customRoleIds = customRoleIds;
      }

      qb.andWhere(`(${roleConditions.join(' OR ')})`, roleParams);

      if (event.branchId) {
        qb.leftJoin('staff.branchAssociations', 'sba').andWhere(
          '(staff.branchId = :branchId OR sba.branchId = :branchId)',
          { branchId: event.branchId },
        );
      }

      const staffMembers = await qb.getMany();
      recipientIds.push(...staffMembers.map((s) => s.userId));
    }

    recipientIds = [...new Set(recipientIds)]; // deduplicate

    if (recipientIds.length === 0) {
      this.logger.warn(
        `[SERVICE-REQUEST] No recipients resolved for ${event.eventName} (clinicId=${event.clinicId}, branchId=${event.branchId}, roles=${systemRoles.join(',')}, customRoleIds=${customRoleIds.join(',')})`,
      );
      return;
    }

    // Build title & message based on event type
    const isOverdue = event.eventName === 'service_request.overdue';
    const isUrgent =
      event.priority === 'URGENT' || event.priority === 'EMERGENCY' || event.priority === 'HIGH' ||
      event.eventName === 'service_request.urgent_reminder';
    const patientName = event.patientName || 'Unknown Patient';

    let title: string;
    let messageBody: string;

    if (isOverdue) {
      title = 'OVERDUE TASK';
      messageBody = `${event.title} — Patient: ${patientName}`;
    } else if (isUrgent) {
      title = 'URGENT TASK REMINDER';
      messageBody = `Task due in ${event.minutesAway || 0} min — ${event.title}, Patient: ${patientName}`;
    } else {
      title = 'Task Reminder';
      messageBody = `Task due in ${event.minutesAway || 0} min — ${event.title}, Patient: ${patientName}`;
    }

    for (const recipientId of recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email'],
      });

      if (!user) continue;

      await this.orchestrator.dispatch({
        type: event.eventName,
        category: notification_category.GENERAL_ALERT,
        recipientIds: [recipientId],
        channels: [NotificationChannel.IN_APP],
        title,
        message: messageBody,
        data: {
          requestId: event.requestId,
          occurrenceId: event.occurrenceId,
          clinicId: event.clinicId,
          branchId: event.branchId,
          email: user.email,
        },
        groupKey: `service-request:${event.requestId}:${event.occurrenceId || event.occurrenceIndex}`,
        priority:
          isOverdue || isUrgent
            ? notification_priority.URGENT
            : notification_priority.HIGH,
      });
    }
  }

  // ==================== Generic Dispatch (Community, etc.) ====================

  @OnEvent('notification.dispatch')
  async handleGenericDispatch(event: NotificationEvent) {
    if (
      !event?.type ||
      !event?.recipientIds ||
      event.recipientIds.length === 0
    ) {
      this.logger.warn(
        '[GENERIC-DISPATCH] Invalid event received, missing type or recipientIds',
      );
      return;
    }
    this.logger.debug(
      `[GENERIC-DISPATCH] Handling type=${event.type} for ${event.recipientIds.length} recipient(s)`,
    );

    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email', 'phoneNumber'],
      });

      if (!user) {
        this.logger.warn(
          `[GENERIC-DISPATCH] User ${recipientId} not found, skipping`,
        );
        continue;
      }

      // Try to render a template if one exists for this event type
      let title = event.title || event.type;
      let message = event.message || '';

      if (this.templateService.hasTemplate(event.type)) {
        const lang = user.preferredLanguage || 'fr';
        const rendered = this.templateService.render(
          event.type,
          lang,
          event.templateContext || event.data || {},
        );
        title = rendered.title;
        message = rendered.body;
      }

      const category =
        event.category ||
        EVENT_CATEGORY_MAP[event.type] ||
        notification_category.GENERAL_ALERT;

      await this.orchestrator.dispatch({
        type: event.type,
        category,
        recipientIds: [recipientId],
        channels: event.channels || [NotificationChannel.IN_APP],
        title,
        message,
        data: {
          ...event.data,
          email: user.email,
          phoneNumber: user.phoneNumber,
        },
        // Default key names the subject: a second result / request within minutes is a new notification.
        groupKey: event.groupKey || `dispatch:${event.type}:${recipientId}:${subjectIdOf(event.data)}`,
        priority: event.priority || notification_priority.NORMAL,
        bulk: event.bulk,
      });
    }
  }

  // ==================== Doctor Leave ====================

  @OnEvent('doctor.leave.*')
  async handleDoctorLeaveEvent(event: any) {
    const eventName: string = event?.eventName;
    if (!eventName || !event?.recipientIds || event.recipientIds.length === 0) {
      this.logger.warn(
        `[DOCTOR-LEAVE] Missing eventName or recipientIds in event: ${JSON.stringify(event)}`,
      );
      return;
    }

    this.logger.log(
      `[DOCTOR-LEAVE] Handling event: ${eventName} for ${event.recipientIds.length} recipient(s)`,
    );

    const category =
      EVENT_CATEGORY_MAP[eventName] || notification_category.LEAVE_REQUEST_STATUS;

    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email', 'phoneNumber'],
      });

      if (!user) {
        this.logger.warn(
          `[DOCTOR-LEAVE] User ${recipientId} not found, skipping`,
        );
        continue;
      }

      const lang = user.preferredLanguage || 'fr';
      let title = eventName;
      let message = '';

      if (this.templateService.hasTemplate(eventName)) {
        const context = event.context || event.data || {};
        const rendered = this.templateService.render(eventName, lang, context);
        title = rendered.title;
        message = rendered.body;
      }

      await this.orchestrator.dispatch({
        type: eventName,
        category,
        recipientIds: [recipientId],
        channels: event.channels || [NotificationChannel.IN_APP],
        title,
        message,
        data: {
          leaveId: event.leaveId,
          doctorId: event.doctorId,
          clinicId: event.clinicId,
          email: user.email,
          phoneNumber: user.phoneNumber,
        },
        groupKey: `doctor-leave:${eventName}:${event.leaveId}:${recipientId}`,
        priority: notification_priority.HIGH,
      });
    }
  }

  // ==================== Staff Leave ====================

  @OnEvent('staff.leave.*')
  async handleStaffLeaveEvent(event: any) {
    const eventName: string = event?.eventName;
    if (!eventName || !event?.recipientIds || event.recipientIds.length === 0) {
      this.logger.warn(
        `[STAFF-LEAVE] Missing eventName or recipientIds in event: ${JSON.stringify(event)}`,
      );
      return;
    }

    this.logger.log(
      `[STAFF-LEAVE] Handling event: ${eventName} for ${event.recipientIds.length} recipient(s)`,
    );

    const category =
      EVENT_CATEGORY_MAP[eventName] || notification_category.LEAVE_REQUEST_STATUS;

    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email', 'phoneNumber'],
      });

      if (!user) {
        this.logger.warn(
          `[STAFF-LEAVE] User ${recipientId} not found, skipping`,
        );
        continue;
      }

      const lang = user.preferredLanguage || 'fr';
      let title = eventName;
      let message = '';

      if (this.templateService.hasTemplate(eventName)) {
        const context = event.context || event.data || {};
        const rendered = this.templateService.render(eventName, lang, context);
        title = rendered.title;
        message = rendered.body;
      }

      await this.orchestrator.dispatch({
        type: eventName,
        category,
        recipientIds: [recipientId],
        channels: event.channels || [NotificationChannel.IN_APP],
        title,
        message,
        data: {
          leaveId: event.leaveId,
          staffId: event.staffId,
          clinicId: event.clinicId,
          email: user.email,
          phoneNumber: user.phoneNumber,
        },
        groupKey: `staff-leave:${eventName}:${event.leaveId}:${recipientId}`,
        priority: notification_priority.HIGH,
      });
    }
  }

  // ==================== Orders ====================

  @OnEvent('order.*')
  async handleOrderEvent(event: any) {
    if (!event?.recipientIds || event.recipientIds.length === 0) {
      this.logger.warn(
        `[ORDER-EVENT] No recipientIds for event: ${event?.eventName}`,
      );
      return;
    }

    this.logger.log(
      `[ORDER-EVENT] Handling event: ${event.eventName} for ${event.recipientIds.length} recipient(s)`,
    );

    const category =
      EVENT_CATEGORY_MAP[event.eventName] ||
      notification_category.GENERAL_ALERT;

    const target = await this.orderTarget(event);

    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage', 'email', 'phoneNumber'],
      });

      if (!user) {
        this.logger.warn(
          `[ORDER-EVENT] User ${recipientId} not found, skipping`,
        );
        continue;
      }

      let title = 'Mise à jour de la demande';
      let message =
        event.context?.orderDescription ||
        (target?.accessionNumber ? `Demande n° ${target.accessionNumber}` : '');

      if (this.templateService.hasTemplate(event.eventName)) {
        const lang = user.preferredLanguage || 'fr';
        const rendered = this.templateService.render(
          event.eventName,
          lang,
          {
            ...event.data,
            ...event.context,
            accessionNumber: event.accessionNumber ?? event.context?.accessionNumber ?? target?.accessionNumber ?? '',
            patientName: target?.patientName ?? '',
          },
        );
        title = rendered.title;
        message = rendered.body;
      }

      await this.orchestrator.dispatch({
        type: event.eventName,
        category,
        recipientIds: [recipientId],
        channels: event.channels || [NotificationChannel.IN_APP],
        title,
        message,
        data: {
          ...event.data,
          ...event.context,
          orderId: target?.orderId ?? event.orderId ?? event.data?.orderId,
          orderType: target?.orderType ?? event.data?.orderType ?? event.orderType,
          // The exact place for this reader: the prescriber's patient file with the order
          // open, the patient's result page, or the lab / radiology desk.
          ...(event.data?.link ? {} : target ? { link: this.orderLinkFor(event.eventName, recipientId, target) } : {}),
          email: user.email,
          phoneNumber: user.phoneNumber,
        },
        // Per event: a status change minutes before the result must not swallow it.
        groupKey: `order:${event.orderId ?? event.data?.orderId}:${event.eventName}:${recipientId}`,
        priority: notification_priority.HIGH,
      });
    }
  }

  /** The order a notification is about, with what is needed to pick each reader's page. */
  private async orderTarget(event: any): Promise<{
    orderId: string;
    orderType: string | null;
    patientId: string | null;
    requesterId: string | null;
    patientUsers: string[];
    accessionNumber: string | null;
    patientName: string | null;
    facilityType: string | null;
  } | null> {
    const orderId: string | undefined = event.orderId ?? event.data?.orderId;
    if (!orderId) return null;
    let patientId: string | null = event.patientId ?? null;
    let requesterId: string | null = event.requesterId ?? null;
    let orderType: string | null = event.data?.orderType ?? event.orderType ?? null;
    const [row] = await this.userRepo.manager
      .query(
        `SELECT o.patient_id, o.requester_id, o.type, o.accession_number, c.facility_type
           FROM ancillary_order o LEFT JOIN clinic c ON c.id = COALESCE(o.destination_clinic_id, o.clinic_id)
          WHERE o.id = $1`,
        [orderId],
      )
      .catch(() => []);
    if (row) {
      // The order row wins: some emitters pass the ordering clinic's patient id.
      patientId = row.patient_id ?? patientId;
      requesterId = row.requester_id ?? requesterId;
      orderType = row.type ?? orderType;
    }
    const patientUsers = await patientNotificationRecipients(this.userRepo.manager, patientId);
    // Names are encrypted columns: read them through the entity.
    const patient = patientId
      ? await this.userRepo.manager
          .getRepository(PatientEntity)
          .findOne({ where: { id: patientId }, select: ['id', 'firstName', 'lastName'] })
          .catch(() => null)
      : null;
    const patientName = patient ? `${patient.lastName ?? ''} ${patient.firstName ?? ''}`.trim() || null : null;
    return {
      orderId,
      orderType,
      patientId,
      requesterId,
      patientUsers,
      accessionNumber: row?.accession_number ?? event.accessionNumber ?? null,
      patientName,
      facilityType: row?.facility_type ?? null,
    };
  }

  private orderLinkFor(
    eventName: string,
    recipientId: string,
    t: { orderId: string; orderType: string | null; patientId: string | null; requesterId: string | null; patientUsers: string[]; facilityType?: string | null },
  ): string | null {
    if (recipientId === t.requesterId) return links.doctorOrder(t.patientId, t.orderId);
    if (t.patientUsers.includes(recipientId)) return links.patientOrder(t.orderType, t.orderId);
    // Staff of the performing facility.
    const type = String(t.orderType ?? '').toUpperCase();
    if (type === 'LAB') {
      return eventName.includes('critical') ? links.labResult(t.orderId) : links.labOrder(t.orderId);
    }
    if (type === 'RADIOLOGY') {
      // A clinic / hospital doing its own imaging works in the clinic portal.
      if (['CLINIC', 'HOSPITAL'].includes(String(t.facilityType ?? '').toUpperCase())) return links.clinicImaging(t.orderId);
      return eventName.startsWith(NOTIFICATION_EVENTS.ORDER_SUBMITTED) || eventName === NOTIFICATION_EVENTS.ORDER_REDO_REQUESTED
        ? links.radiologyScheduling(t.orderId)
        : links.radiologyOrder(t.orderId);
    }
    return null;
  }
}
