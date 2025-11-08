import { Injectable } from '@nestjs/common';
import { EventPublisher } from 'src/events/event.publisher';
import { AppointmentRepository } from './appointment.repository';
import { DoctorAvailabilityService } from 'src/doctor_availability/doctor_availability.service';
import { DoctorAvailabilityRepository } from 'src/doctor_availability/doctor_availability.repository';

@Injectable()
export class AppointmentServiceEvents {
  constructor(private readonly events: EventPublisher) { }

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
export class AppointmentService {
  constructor(
    private readonly appointmentRepository: AppointmentRepository,
    private readonly doctorAvailabilityRepository: DoctorAvailabilityRepository,
  ) { }
  // ==================== APPOINTMENT ENTITY CRUD ====================
  
  // ==================== APPOINTMENT QUERY METHODS ====================
  // ==================== APPOINTMENT SLOT CRUD ====================
  // ==================== APPOINTMENT SLOT QUERY METHODS ====================

}
