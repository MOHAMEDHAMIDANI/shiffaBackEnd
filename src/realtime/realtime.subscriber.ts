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

@Injectable()
export class RealtimeSubscriber implements OnModuleInit {
  private readonly logger = new Logger(RealtimeSubscriber.name);

  constructor(
    private readonly broker: RealtimeBroker,
    private readonly appointmentsGateway: AppointmentsGateway,
    @Optional()
    @Inject(QueueGateway)
    private readonly queueGateway?: QueueGateway,
  ) { }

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
            patientUserId: data.patientUserId ?? (data.userId as string | undefined),
            doctorUserId: data.doctorUserId ?? (data.doctorId as string | undefined),
          };
          this.appointmentsGateway.emitAppointmentEvent(event, normalized);
        }
      }
    });

    // ── Notifications ─────────────────────────────────────────────────────
    await this.broker.subscribe('notifications', (payload) => {
      const { userId, notification } = payload || {};
      if (!userId) return;
      pushSseToUser(userId, { type: 'notification', notification });
    });

    // ── Queue / clinic-queue events ───────────────────────────────────────
    await this.broker.subscribe('queue', (payload) => {
      const { event, data } = payload || {};
      if (!event || !data) return;
      if (this.queueGateway) {
        this.queueGateway.emitQueueEvent(event, data);
      }
    });

    this.logger.log(
      'RealtimeSubscriber listening on channels: appointments, notifications, queue',
    );
  }
}
