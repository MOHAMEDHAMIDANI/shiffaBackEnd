import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { NotificationOrchestrator } from '../services/notification-orchestrator.service';
import { NotificationTemplateService } from '../services/notification-template.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  NotificationChannel,
  notification_category,
  notification_priority,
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
  EVENT_CATEGORY_MAP,
} from '../events/notification-events';

@Injectable()
export class NotificationListener {
  private readonly logger = new Logger(NotificationListener.name);

  constructor(
    private readonly orchestrator: NotificationOrchestrator,
    private readonly templateService: NotificationTemplateService,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
  ) {}

  // ==================== Appointments ====================

  @OnEvent('appointment.*')
  async handleAppointmentEvent(event: AppointmentNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    const recipientIds = this.resolveAppointmentRecipients(event);

    for (const recipientId of recipientIds) {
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
          email: user.email,
          phoneNumber: user.phoneNumber,
        },
        groupKey: `appointment:${event.appointmentId}:${event.eventName}`,
        priority: this.getAppointmentPriority(event.eventName),
      });
    }
  }

  private resolveAppointmentRecipients(
    event: AppointmentNotificationPayload,
  ): string[] {
    const recipients: string[] = [];
    if (event.patientId) recipients.push(event.patientId);
    if (event.doctorId) recipients.push(event.doctorId);
    return [...new Set(recipients)]; // deduplicate
  }

  private getAppointmentPriority(
    eventName: string,
  ): notification_priority {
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

  @OnEvent('queue.*')
  async handleQueueEvent(event: QueueNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    const user = await this.userRepo.findOne({
      where: { id: event.patientId },
      select: ['id', 'preferredLanguage', 'email', 'phoneNumber'],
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
      notification_category.GENERAL_ALERT;

    await this.orchestrator.dispatch({
      type: event.eventName,
      category,
      recipientIds: [event.patientId],
      channels: event.channels,
      title,
      message: body,
      data: {
        ...event.data,
        email: user.email,
        phoneNumber: user.phoneNumber,
      },
      groupKey: `queue:${event.ticketId}:${event.eventName}`,
      priority:
        event.eventName === 'queue.ticket.called'
          ? notification_priority.URGENT
          : notification_priority.NORMAL,
    });
  }

  // ==================== Prescriptions ====================

  @OnEvent('prescription.*')
  async handlePrescriptionEvent(event: PrescriptionNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    const recipientIds = [event.patientId];
    if (event.doctorId) recipientIds.push(event.doctorId);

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
          email: user.email,
          phoneNumber: user.phoneNumber,
        },
        groupKey: `prescription:${event.prescriptionId}:${event.eventName}`,
      });
    }
  }

  // ==================== Chat ====================

  @OnEvent('chat.*')
  async handleChatEvent(event: ChatNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    for (const recipientId of event.recipientIds) {
      // Skip the sender
      if (recipientId === event.senderId) continue;

      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage'],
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

      await this.orchestrator.dispatch({
        type: event.eventName,
        category,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: event.data,
        groupKey: `chat:${event.conversationId}:${recipientId}`,
      });
    }
  }

  // ==================== Clinic ====================

  @OnEvent('clinic.*')
  async handleClinicEvent(event: ClinicNotificationPayload) {
    if (!event?.eventName || !event?.channels) return;
    this.logger.debug(`Handling ${event.eventName}`);

    for (const recipientId of event.recipientIds) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'preferredLanguage'],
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
        notification_category.CLINIC_ANNOUNCEMENT;

      await this.orchestrator.dispatch({
        type: event.eventName,
        category,
        recipientIds: [recipientId],
        channels: event.channels,
        title,
        message: body,
        data: event.data,
        groupKey: `clinic:${event.clinicId}:${event.eventName}`,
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
          email: user.email,
          phoneNumber: user.phoneNumber,
        },
        groupKey: `doctor:${event.doctorId}:${event.eventName}`,
      });
    }
  }

  // ==================== Video Consultation ====================

  @OnEvent('video.*')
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

  // ==================== Security ====================

  @OnEvent('security.*')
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
}
