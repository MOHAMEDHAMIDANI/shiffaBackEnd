import {
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { RealtimeBroker } from './realtime.broker';
import { AppointmentsGateway } from 'src/appointment/appointments.gateway';
import { pushSseToUser } from 'src/notification/notification.sse.controller';
import { QueueGateway } from 'src/clinic_queue/queue.gateway';
import { NotificationGateway } from 'src/notification/notification.gateway';

@Injectable()
export class RealtimeSubscriber implements OnModuleInit {
  private readonly logger = new Logger(RealtimeSubscriber.name);

  constructor(
    private readonly broker: RealtimeBroker,
    private readonly appointmentsGateway: AppointmentsGateway,
    @Optional()
    @Inject(QueueGateway)
    private readonly queueGateway?: QueueGateway,
    @Optional()
    @Inject(NotificationGateway)
    private readonly notificationGateway?: NotificationGateway,
  ) {}

  async onModuleInit() {
    // ── Appointment events ────────────────────────────────────────────────
    // Each payload shape: { event: string, data: AppointmentEventPayload }
    // The gateway wrappers resolve doctorId (profile) → doctorUserId before emitting.
    await this.broker.subscribe('appointments', (payload) => {
      const { event, data } = payload || {};
      if (!event || !data) return;

      switch (event) {
        case 'appointment:booked':
          this.appointmentsGateway.emitAppointmentBooked({
            appointmentId: data.appointmentId as string,
            patientUserId: (data.patientUserId as string) || '',
            doctorId: data.doctorId as string,
            clinicId: data.clinicId as string | undefined,
            branchId: data.branchId as string | undefined,
          });
          break;

        case 'appointment:cancelled':
          this.appointmentsGateway.emitAppointmentCancelled({
            appointmentId: data.appointmentId as string,
            patientUserId: (data.patientUserId as string) || '',
            doctorId: data.doctorId as string,
            clinicId: data.clinicId as string | undefined,
            branchId: data.branchId as string | undefined,
          });
          break;

        case 'appointment:rescheduled':
          this.appointmentsGateway.emitAppointmentRescheduled({
            appointmentId: data.appointmentId as string,
            patientUserId: (data.patientUserId as string) || '',
            doctorId: data.doctorId as string,
            clinicId: data.clinicId as string | undefined,
            branchId: data.branchId as string | undefined,
          });
          break;

        case 'appointment:completed':
          this.appointmentsGateway.emitAppointmentCompleted({
            appointmentId: data.appointmentId as string,
            patientUserId: (data.patientUserId as string) || '',
            doctorId: data.doctorId as string,
            clinicId: data.clinicId as string | undefined,
            branchId: data.branchId as string | undefined,
          });
          break;

        case 'appointment:no_show':
          this.appointmentsGateway.emitAppointmentNoShow({
            appointmentId: data.appointmentId as string,
            patientUserId: (data.patientUserId as string) || '',
            doctorId: data.doctorId as string,
            clinicId: data.clinicId as string | undefined,
            branchId: data.branchId as string | undefined,
          });
          break;

        default: {
          // ── EventPublisher-originated events ─────────────────────────────
          // AppointmentServiceEvents uses EventPublisher which publishes with
          // field names { userId, doctorId } instead of { patientUserId, doctorUserId }.
          // Map them so emitAppointmentEvent can route to the correct rooms.
          const normalized = {
            ...data,
            patientUserId:
              data.patientUserId ?? (data.userId as string | undefined),
            doctorUserId:
              data.doctorUserId ?? (data.doctorId as string | undefined),
          };
          this.appointmentsGateway.emitAppointmentEvent(event, normalized);
        }
      }
    });

    // ── Notifications ─────────────────────────────────────────────────────
    await this.broker.subscribe('notifications', (payload) => {
      const { event, data } = payload || {};
      if (!event || !data) return;

      // Emit to WebSocket clients
      if (this.notificationGateway) {
        const userIds = Array.isArray(data.recipientIds)
          ? data.recipientIds
          : [data.userId];

        for (const userId of userIds) {
          if (userId) {
            this.notificationGateway.emitToUser(userId, event, data);
          }
        }
      }

      // Also push to SSE clients as a fallback/alternative
      const userIds = Array.isArray(data.recipientIds)
        ? data.recipientIds
        : [data.userId];
      for (const userId of userIds) {
        if (userId) {
          pushSseToUser(userId, { type: event, notification: data });
        }
      }
    });

    // ── Queue / clinic-queue events ───────────────────────────────────────
    await this.broker.subscribe('queue', (payload) => {
      const { event, data } = payload || {};
      if (!event || !data) return;
      if (this.queueGateway) {
        // Map backend events to frontend-expected names
        let frontendEvent = event;

        if (event.startsWith('queue:')) {
          const type = event.split(':')[1];
          switch (type) {
            case 'ticketJoined':
            case 'ticketAdded':
              frontendEvent = 'queue:updated';
              break;
            case 'ticketCalled':
              frontendEvent = 'ticket:called';
              break;
            case 'ticketServiceStarted':
            case 'ticketCompleted':
            case 'ticketNoShow':
            case 'ticketCancelled':
            case 'ticketTransferred':
            case 'ticketResumed':
            case 'noShowsExpired':
              frontendEvent = 'ticket:statusChanged';
              break;
            case 'sessionOpened':
            case 'sessionPaused':
            case 'sessionResumed':
            case 'sessionClosed':
              frontendEvent = 'queue:sessionStatusChanged';
              break;
          }
        }

        this.queueGateway.emitQueueEvent(frontendEvent, data);
      }
    });

    this.logger.log(
      'RealtimeSubscriber listening on channels: appointments, notifications, queue',
    );
  }
}
