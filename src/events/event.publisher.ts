import { Injectable, Inject } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { RealtimeBroker } from 'src/realtime/realtime.broker';


@Injectable()
export class EventPublisher {
  constructor(
    private readonly broker: RealtimeBroker,
    @Inject(EventEmitter2) private readonly eventEmitter: EventEmitter2,
  ) {}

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
    // Also emit to NestJS event bus
    this.eventEmitter.emit(event, data);
  }
}
