import { Injectable, Inject } from '@nestjs/common';
import { EventPublisher } from 'src/events/event.publisher';
import { AppointmentRepository } from './repositories/appointment.repository';
import { DoctorAvailabilityService } from 'src/doctor_availability/doctor_availability.service';
import { DoctorAvailabilityRepository } from 'src/doctor_availability/doctor_availability.repository';
import { Redis } from 'ioredis';
import { Queue } from 'bullmq';
import { InjectQueue } from '@nestjs/bullmq';
import { REDIS_CLIENTS } from 'src/redis/redis.module';
import { AppointmentSlotRepository } from './repositories/appointmentSlot.repository';
import { AppointmentDayRepository } from './repositories/appointmentDay.repository';
import { RecurringAppointmentRepository } from './repositories/recurringAppointment.repository';
import { BookAppointmentDto } from './dto/book-appointment.dto';
import { Request, Response } from 'express';
import { UserRepository } from 'src/user/user.repository';
@Injectable()
export class AppointmentServiceEvents {
  constructor(
    private readonly events: EventPublisher,
    @Inject(REDIS_CLIENTS.CACHE) private redis: Redis,
    @InjectQueue('appointment-generation') private queue: Queue,
  ) { }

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
    private readonly recurringAppointmentRepository: RecurringAppointmentRepository,
    private readonly appointmentDayRepository: AppointmentDayRepository,
    private readonly appointmentSlotRepository: AppointmentSlotRepository,
    private readonly doctorAvailabilityService: DoctorAvailabilityService,
    private readonly events: AppointmentServiceEvents,
    private readonly doctorAvailabilityRepository: DoctorAvailabilityRepository,
    private readonly userRepository : UserRepository
  ) { }
  async userBookAppointment( bookAppointmentDto: BookAppointmentDto, req: Request, res: Response) {
    const user = await this.userRepository.findOneById(req.user.sub);
    if (!user) {
      throw new Error('User not found');
    }
  }
}
