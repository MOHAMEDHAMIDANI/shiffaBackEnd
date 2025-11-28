import { Injectable, Inject, BadRequestException, NotFoundException } from '@nestjs/common';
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
import { CreateRecurringAppointmentDto } from './dto/create-recurring_appointment.dto';
import { CalenderService } from './calender.service';
import { UpdateRecurringAppointmentDto } from './dto/update-recurring_appointment.dto';
import { appointment_status } from 'src/common/enum/all.enum';
import { CreateRecurringPatternDto } from './dto/create-recurring_pattern.dto';
import { UpdateRecurringPatternDto } from './dto/update-recurring_pattern.dto';
import { DoctorService } from 'src/doctor/doctor.service';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import { patientRepository } from 'src/patient/patient.repository';
import { CreateAppointmentDayDto } from './dto/create-appointment_day.dto';

@Injectable()
export class AppointmentServiceEvents {
  constructor(
    private readonly events: EventPublisher,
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
    private readonly events: AppointmentServiceEvents,
    private readonly userRepository: UserRepository,
    private calenderService: CalenderService,
    private readonly doctorRepository: DoctorRepository,
    private readonly patientRepository : patientRepository,
    
    @InjectQueue('appointment-generation') private queue: Queue,
  ) { }

  async userBookAppointment(bookAppointmentDto: BookAppointmentDto, req: Request, res: Response) {
    //TODO: modify the code here so it can accept the clinic branch not the clinic id
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }
      const patient = await this.patientRepository.findPatientByUserId(user.id);
      if (!patient) {
        throw new BadRequestException("Patient profile not found for user");
      }
      const { clinicId, doctorId, startTime, endTime, date } = bookAppointmentDto;
      const dayDate = new Date(date);

      // find or create appointment day
      let appointmentDay = await this.appointmentDayRepository.findDayByDoctorAndDate(doctorId, dayDate);
      if (!appointmentDay) {
        // create using DTO shape expected by repository
        const createDayDto: CreateAppointmentDayDto = {
          clinicId,
          doctorId,
          date: dayDate,
          startTime,
          endTime,
        };
        appointmentDay = await this.appointmentDayRepository.createDay(createDayDto);
      }

      let slot = await this.appointmentSlotRepository.findSlotByDayAndTime(doctorId, clinicId, startTime, endTime, appointmentDay.id);
      if (!slot) {
        slot = await this.appointmentSlotRepository.createSlot({
          appointmentDayId: appointmentDay.id,
          doctorId,
          clinicId,
          startTime,
          endTime,
          isBooked: false,
        } as any);
      }

      const bookedSlot = await this.appointmentSlotRepository.bookSlot(slot.id, patient.id);

      // create appointment record referencing the booked slot
      const appointmentDto: any = {
        slotId: bookedSlot.id,
        userId: user.id,
        clinicId,
        doctorId,
        appointmentType: 'ONLINE',
      };
      const appointment = await this.appointmentRepository.createAppointment(appointmentDto);

      // emit events
      this.events.emitCreated({ appointmentId: appointment.id, userId: user.id, doctorId, clinicId });

      return res.send({ message: 'Appointment Booked Successfully', appointment: appointment });
    } catch (err) {
      // log and return generic error
      console.error('userBookAppointment error:', err);
      return res.status(500).send({ message: 'Failed to book appointment', error: err?.message });
    }
  }

  async userCancelAppointment(id: string, req: Request, res: Response) {
    const user = await this.userRepository.findOneById(req.user.sub);
    if (!user) {
      throw new BadRequestException("User not found");
    }
    const appointment = await this.appointmentRepository.findOneById(id);
    if (!appointment) {
      throw new BadRequestException("Appointment not found");
    }
    await this.appointmentSlotRepository.unBookSlot(appointment.slotId);
    this.events.emitStatusChanged({ appointmentId: id, userId: user.id, doctorId: appointment.doctorId, clinicId: appointment.clinicId, status: 'CANCELLED' });
    return res.send({ message: 'Appointment Cancelled Successfully' });
  }

  async bookRecurringAppointment(createRecurringAppointmentDto: CreateRecurringPatternDto, req: Request, res: Response) {
    // TODO: fix fix fix ungentle
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }
      const doctor = await this.doctorRepository.findOne(user.id);
      if (!doctor) {
        return res.status(404).send({ message: 'Doctor not found' });
      }
      const pattern = await this.recurringAppointmentRepository.createPattern({
        frequency: createRecurringAppointmentDto.frequency,
        interval: createRecurringAppointmentDto.interval,
        daysOfWeek: createRecurringAppointmentDto.daysOfWeek,
        dayOfMonth: createRecurringAppointmentDto.dayOfMonth,
        endDate: createRecurringAppointmentDto.endDate,
        timezone: createRecurringAppointmentDto.timezone
      });

      // Create recurring appointment
      const recurringAppointment = await this.recurringAppointmentRepository.createRecurringAppointment({
        //TODO: fix fix fix ungentle make it passable from the end point
        clinicId: '1112',
        doctorId: doctor.id,
        patternId: pattern.id,
        startDate: createRecurringAppointmentDto.startDate,
        endDate: createRecurringAppointmentDto.endDate,
        isActive: createRecurringAppointmentDto.isActive ?? true,
        userId: user.id,
        appointmentType: 'ONLINE',
      });

      // Generate initial occurrences
      await this.queue.add('generate-recurring-initial', {
        recurringAppointmentId: recurringAppointment.id,
        count: 5, // Generate 5 initial appointments
      });

      return res.send({
        message: 'Recurring appointment scheduled successfully',
        recurringAppointmentId: recurringAppointment.id,
        patternId: pattern.id
      });
    } catch (err) {
      console.error('bookRecurringAppointment error:', err);
      return res.status(500).send({ message: 'Failed to book recurring appointment', error: err?.message });
    }
  }

  async userCancelRecurringAppointment(id: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const recurringAppointment = await this.recurringAppointmentRepository.findRecurringAppointmentById(id);
      if (!recurringAppointment || recurringAppointment.userId !== user.id) {
        return res.status(404).send({ message: 'Recurring appointment not found' });
      }

      // Cancel all future appointments in this series
      await this.appointmentRepository.cancelFutureRecurringAppointments(recurringAppointment.patternId);

      // Mark recurring appointment as inactive
      await this.recurringAppointmentRepository.updateRecurringAppointment(id, { isActive: false });

      return res.send({ message: 'Recurring appointment cancelled successfully' });
    } catch (err) {
      console.error('userCancelRecurringAppointment error:', err);
      return res.status(500).send({ message: 'Failed to cancel recurring appointment', error: err?.message });
    }
  }


  async getUserAppointments(page: number, limit: number, status: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const skip = (page - 1) * limit;
      let appointments;

      if (status) {
        appointments = await this.appointmentRepository.findAppointmentsByUserWithStatus(
          user.id,
          status as appointment_status,
          skip,
          limit
        );
      } else {
        appointments = await this.appointmentRepository.findAppointmentsByUserPaginated(user.id, skip, limit);
      }

      const total = await this.appointmentRepository.countUserAppointments(user.id, status as appointment_status);

      return res.send({
        appointments,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      });
    } catch (err) {
      console.error('getUserAppointments error:', err);
      return res.status(500).send({ message: 'Failed to get user appointments', error: err?.message });
    }
  }

  async getUpcomingAppointments(limit: number, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const appointments = await this.appointmentRepository.findUpcomingAppointmentsByUser(user.id);
      const upcoming = appointments.slice(0, limit);

      return res.send({ appointments: upcoming });
    } catch (err) {
      console.error('getUpcomingAppointments error:', err);
      return res.status(500).send({ message: 'Failed to get upcoming appointments', error: err?.message });
    }
  }

  async getAppointmentById(id: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const appointment = await this.appointmentRepository.findAppointmentById(id);
      if (!appointment || appointment.userId !== user.id) {
        return res.status(404).send({ message: 'Appointment not found' });
      }

      return res.send({ appointment });
    } catch (err) {
      console.error('getAppointmentById error:', err);
      return res.status(500).send({ message: 'Failed to get appointment', error: err?.message });
    }
  }

  async rescheduleAppointment(id: string, newSlotId: string, reason: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const appointment = await this.appointmentRepository.findAppointmentById(id);
      if (!appointment || appointment.userId !== user.id) {
        return res.status(404).send({ message: 'Appointment not found' });
      }

      const newSlot = await this.appointmentSlotRepository.findSlotById(newSlotId);
      if (!newSlot || newSlot.isBooked) {
        return res.status(400).send({ message: 'Slot not available' });
      }

      // Free old slot
      await this.appointmentSlotRepository.unBookSlot(appointment.slotId);

      // Book new slot
      await this.appointmentSlotRepository.bookSlot(newSlotId, user.id);

      // Update appointment with new slot
      await this.appointmentRepository.updateAppointment(id, {
        slotId: newSlotId,
        rescheduleReason: reason
      } as any);

      this.events.emitUpdated({ appointmentId: id, userId: user.id, doctorId: appointment.doctorId, clinicId: appointment.clinicId });

      return res.send({ message: 'Appointment rescheduled successfully' });
    } catch (err) {
      console.error('rescheduleAppointment error:', err);
      return res.status(500).send({ message: 'Failed to reschedule appointment', error: err?.message });
    }
  }

  async getUserRecurringAppointments(page: number, limit: number, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const skip = (page - 1) * limit;
      const recurringAppointments = await this.recurringAppointmentRepository.findRecurringAppointmentsByUserPaginated(
        user.id, skip, limit
      );

      const total = await this.recurringAppointmentRepository.countUserRecurringAppointments(user.id);

      return res.send({
        recurringAppointments,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      });
    } catch (err) {
      console.error('getUserRecurringAppointments error:', err);
      return res.status(500).send({ message: 'Failed to get recurring appointments', error: err?.message });
    }
  }

  async getRecurringAppointmentById(id: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const recurringAppointment = await this.recurringAppointmentRepository.findRecurringAppointmentById(id);
      if (!recurringAppointment || recurringAppointment.userId !== user.id) {
        return res.status(404).send({ message: 'Recurring appointment not found' });
      }

      return res.send({ recurringAppointment });
    } catch (err) {
      console.error('getRecurringAppointmentById error:', err);
      return res.status(500).send({ message: 'Failed to get recurring appointment', error: err?.message });
    }
  }

  async cancelRecurringAppointment(id: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const recurringAppointment = await this.recurringAppointmentRepository.findRecurringAppointmentById(id);
      if (!recurringAppointment || recurringAppointment.userId !== user.id) {
        return res.status(404).send({ message: 'Recurring appointment not found' });
      }

      await this.recurringAppointmentRepository.updateRecurringAppointment(id, { isActive: false });

      return res.send({ message: 'Recurring appointment series cancelled successfully' });
    } catch (err) {
      console.error('cancelRecurringAppointment error:', err);
      return res.status(500).send({ message: 'Failed to cancel recurring appointment series', error: err?.message });
    }
  }

  async resumeRecurringAppointment(id: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const recurringAppointment = await this.recurringAppointmentRepository.findRecurringAppointmentById(id);
      if (!recurringAppointment || recurringAppointment.userId !== user.id) {
        return res.status(404).send({ message: 'Recurring appointment not found' });
      }

      await this.recurringAppointmentRepository.updateRecurringAppointment(id, { isActive: true });

      // Regenerate future appointments
      await this.queue.add('regenerate-recurring', {
        recurringAppointmentId: id,
      });

      return res.send({ message: 'Recurring appointment series resumed successfully' });
    } catch (err) {
      console.error('resumeRecurringAppointment error:', err);
      return res.status(500).send({ message: 'Failed to resume recurring appointment series', error: err?.message });
    }
  }

  async getDoctorAppointments(doctorId: string, startDate: string, endDate: string, page: number, limit: number, res: Response) {
    try {
      const skip = (page - 1) * limit;
      const start = startDate ? new Date(startDate) : new Date();
      const end = endDate ? new Date(endDate) : new Date();
      end.setDate(end.getDate() + 30);

      const appointments = await this.appointmentRepository.findAppointmentsByDoctorAndDateRange(
        doctorId, start, end, skip, limit
      );

      const total = await this.appointmentRepository.countAppointmentsByDoctorAndDateRange(doctorId, start, end);

      return res.send({
        appointments,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      });
    } catch (err) {
      console.error('getDoctorAppointments error:', err);
      return res.status(500).send({ message: 'Failed to get doctor appointments', error: err?.message });
    }
  }

  async getClinicAppointments(clinicId: string, startDate: string, endDate: string, page: number, limit: number, res: Response) {
    try {
      const skip = (page - 1) * limit;
      const start = startDate ? new Date(startDate) : new Date();
      const end = endDate ? new Date(endDate) : new Date();
      end.setDate(end.getDate() + 30);

      const appointments = await this.appointmentRepository.findAppointmentsByClinicAndDateRange(
        clinicId, start, end, skip, limit
      );

      const total = await this.appointmentRepository.countAppointmentsByClinicAndDateRange(clinicId, start, end);

      return res.send({
        appointments,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      });
    } catch (err) {
      console.error('getClinicAppointments error:', err);
      return res.status(500).send({ message: 'Failed to get clinic appointments', error: err?.message });
    }
  }

  async getDoctorStats(doctorId: string, startDate: Date, endDate: Date, res: Response) {
    try {
      const totalAppointments = await this.appointmentRepository.countAppointmentsByDoctorAndDateRange(
        doctorId, startDate, endDate
      );

      const completedAppointments = await this.appointmentRepository.countAppointmentsByDoctorAndDateRange(
        doctorId, startDate, endDate, [appointment_status.COMPLETED]
      );

      const cancelledAppointments = await this.appointmentRepository.countAppointmentsByDoctorAndDateRange(
        doctorId, startDate, endDate, [appointment_status.CANCELLED]
      );
      return res.send({
        totalAppointments,
        completedAppointments,
        cancelledAppointments,
        completionRate: totalAppointments > 0 ? (completedAppointments / totalAppointments) * 100 : 0,
        cancellationRate: totalAppointments > 0 ? (cancelledAppointments / totalAppointments) * 100 : 0,
        period: { startDate, endDate },
      });
    } catch (err) {
      console.error('getDoctorStats error:', err);
      return res.status(500).send({ message: 'Failed to get doctor stats', error: err?.message });
    }
  }

  async getAvailableSlots(clinicId: string, doctorId: string, date: Date, res: Response) {
    try {
      const slots = await this.appointmentSlotRepository.findAvailableSlots(doctorId, clinicId, date);
      return res.send({ slots, date });
    } catch (err) {
      console.error('getAvailableSlots error:', err);
      return res.status(500).send({ message: 'Failed to get available slots', error: err?.message });
    }
  }

  async getAvailabilitySummary(clinicId: string, doctorId: string, startDate: Date, endDate: Date, res: Response) {
    try {
      const summary = await this.calenderService.getAvailabilitySummary(
        clinicId, doctorId, startDate, endDate
      );
      return res.send(summary);
    } catch (err) {
      console.error('getAvailabilitySummary error:', err);
      return res.status(500).send({ message: 'Failed to get availability summary', error: err?.message });
    }
  }

}