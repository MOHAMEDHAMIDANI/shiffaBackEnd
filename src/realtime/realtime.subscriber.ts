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
  ) {}

  async onModuleInit() {
    await this.broker.subscribe('appointments', (payload) => {
      const { event, data } = payload || {};
      if (!event || !data) return;
      this.appointmentsGateway.emitAppointmentEvent(event, data);
    });

    await this.broker.subscribe('notifications', (payload) => {
      const { userId, notification } = payload || {};
      if (!userId) return;
      pushSseToUser(userId, { type: 'notification', notification });
    });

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
