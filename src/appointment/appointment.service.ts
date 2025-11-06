import { Injectable } from '@nestjs/common';
import { EventPublisher } from 'src/events/event.publisher';

@Injectable()
export class AppointmentServiceEvents {
  constructor(private readonly events: EventPublisher) {}

  emitStatusChanged(payload: { appointmentId: string; userId?: string; doctorId?: string; clinicId?: string; status: string; }) {
    this.events.publishAppointment('appointmentStatusChanged', payload);
  }

  emitCreated(payload: { appointmentId: string; userId?: string; doctorId?: string; clinicId?: string; }) {
    this.events.publishAppointment('appointmentCreated', payload);
  }

  emitUpdated(payload: { appointmentId: string; userId?: string; doctorId?: string; clinicId?: string; }) {
    this.events.publishAppointment('appointmentUpdated', payload);
  }
}

@Injectable()
export class AppointmentService {}
