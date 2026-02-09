import { Injectable } from '@nestjs/common';
import { RealtimeBroker } from 'src/realtime/realtime.broker';

@Injectable()
export class EventPublisher {
  constructor(private readonly broker: RealtimeBroker) {}

  async publishAppointment(event: string, data: any) {
    // channel: 'appointments'
    await this.broker.publish('appointments', { event, data });
  }

  async publishNotification(userId: string, notification: any) {
    // channel: 'notifications'
    await this.broker.publish('notifications', { userId, notification });
  }

  async publishQueue(event: string, data: any) {
    // channel: 'queue'
    await this.broker.publish('queue', { event, data });
  }
}
