import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { RealtimeBroker } from './realtime.broker';
import { AppointmentsGateway } from 'src/appointment/appointments.gateway';
import { pushSseToUser } from 'src/notification/notification.sse.controller';

@Injectable()
export class RealtimeSubscriber implements OnModuleInit {
  private readonly logger = new Logger(RealtimeSubscriber.name);

  constructor(
    private readonly broker: RealtimeBroker,
    private readonly appointmentsGateway: AppointmentsGateway,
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

    this.logger.log('RealtimeSubscriber listening on channels: appointments, notifications');
  }
}


