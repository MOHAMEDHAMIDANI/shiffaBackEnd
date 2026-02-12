import {
  Injectable,
  Inject,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { EventPublisher } from 'src/events/event.publisher';
import { NotificationChannel } from 'src/common/enum/all.enum';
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
import { DataSource } from 'typeorm';
import { AppointmentDayEntity } from './entity/appointment-day.entity';
import { AppointmentSlotEntity } from './entity/appointment_slot.entity';
import { AppointmentEntity } from './entity/appointment.entity';
import { ClinicMemberService } from 'src/clinic_member/clinic_member.service';
import { clinic_member_source } from 'src/common/enum/all.enum';

@Injectable()
export class AppointmentServiceEvents {
  constructor(private readonly events: EventPublisher) {}

  emitStatusChanged(payload: {
    appointmentId: string;
    userId?: string;
    doctorId?: string;
    clinicId?: string;
    status: string;
  }) {
    this.events.publishAppointment('appointmentStatusChanged', payload);
  }

  emitCreated(payload: {
    appointmentId: string;
    userId?: string;
    doctorId?: string;
    clinicId?: string;
  }) {
    this.events.publishAppointment('appointmentCreated', payload);
  }

  emitUpdated(payload: {
    appointmentId: string;
    userId?: string;
    doctorId?: string;
    clinicId?: string;
  }) {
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
    private readonly patientRepository: patientRepository,
    private readonly clinicMemberService: ClinicMemberService,

    @InjectQueue('appointment-generation') private queue: Queue,
    private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async userBookAppointment(
    bookAppointmentDto: BookAppointmentDto,
    req: Request,
    res: Response,
  ) {
    //TODO: modify the code here so it can accept the clinic branch not the clinic id
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }
      const patient = await this.patientRepository.findPatientByUserId(user.id);
      if (!patient) {
        throw new BadRequestException('Patient profile not found for user');
      }
      const { clinicId, doctorId, startTime, endTime, date } =
        bookAppointmentDto;
      const dayDate = new Date(date);

      // Perform the booking + appointment creation inside a DB transaction
      let appointment;
      try {
        appointment = await this.dataSource.transaction(async (manager) => {
          const isoDate = dayDate.toISOString().split('T')[0];

          // find existing day (date-only compare)
          let appointmentDay = await manager
            .createQueryBuilder(AppointmentDayEntity, 'day')
            .where('day.doctorId = :doctorId', { doctorId })
            .andWhere('CAST(day.date AS DATE) = :isoDate', { isoDate })
            .getOne();

          if (!appointmentDay) {
            const createDay = manager.create(AppointmentDayEntity, {
              clinicId,
              doctorId,
              date: dayDate,
              startTime,
              endTime,
            });
            appointmentDay = await manager.save(createDay);
          }

          // find or create slot for the day/time
          let slot = await manager
            .getRepository(AppointmentSlotEntity)
            .findOne({
              where: {
                doctorId,
                clinicId,
                startTime,
                endTime,
                appointmentDayId: appointmentDay.id,
              },
            });

          if (!slot) {
            const slotEntity = manager.create(AppointmentSlotEntity, {
              appointmentDayId: appointmentDay.id,
              doctorId,
              clinicId,
              startTime,
              endTime,
              isBooked: false,
            });
            slot = await manager.save(slotEntity);
          }

          // atomic update to book the slot within the transaction
          const result = await manager
            .createQueryBuilder()
            .update(AppointmentSlotEntity)
            .set({
              isBooked: true,
              userId: patient.id,
              status: appointment_status.BOOKED,
            })
            .where('id = :id', { id: slot.id })
            .andWhere('isBooked = :isBooked', { isBooked: false })
            .andWhere('isBlocked = :isBlocked', { isBlocked: false })
            .execute();

          if (!result.affected || result.affected === 0) {
            throw new Error('Failed to book slot (already booked or blocked)');
          }

          // create appointment record referencing the booked slot
          const appointmentDto: any = {
            slotId: slot.id,
            userId: user.id,
            clinicId,
            doctorId,
            appointmentType: 'ONLINE',
          };

          const created = await manager.save(
            manager.create(AppointmentEntity, appointmentDto),
          );
          return created;
        });
      } catch (txErr) {
        console.error('Transaction failed while booking appointment:', txErr);
        return res
          .status(400)
          .send({
            message: 'Failed to book appointment',
            error: txErr?.message,
          });
      }

      // emit events
      this.events.emitCreated({
        appointmentId: appointment.id,
        userId: user.id,
        doctorId,
        clinicId,
      });

      // Notification event
      this.eventEmitter.emit('appointment.created', {
        eventName: 'appointment.created',
        appointmentId: appointment.id,
        patientId: user.id,
        doctorId,
        clinicId,
        channels: [NotificationChannel.IN_APP, NotificationChannel.PUSH],
        context: {
          date: bookAppointmentDto.date,
          time: bookAppointmentDto.startTime,
        },
        data: { appointmentId: appointment.id },
      });

      return res.send({
        message: 'Appointment Booked Successfully',
        appointment,
      });
    } catch (err) {
      // log and return generic error
      console.error('userBookAppointment error:', err);
      return res
        .status(500)
        .send({ message: 'Failed to book appointment', error: err?.message });
    }
  }

  async userCancelAppointment(id: string, req: Request, res: Response) {
    const user = await this.userRepository.findOneById(req.user.sub);
    if (!user) {
      throw new BadRequestException('User not found');
    }
    const appointment = await this.appointmentRepository.findOneById(id);
    if (!appointment) {
      throw new BadRequestException('Appointment not found');
    }

    // Ensure ownership
    if (appointment.userId !== user.id) {
      return res
        .status(403)
        .send({
          message: 'Forbidden: cannot cancel appointment you do not own',
        });
    }

    // Do cancel inside a transaction to keep appointment status and slot consistent
    try {
      await this.dataSource.transaction(async (manager) => {
        await manager.update(AppointmentEntity, { id }, {
          status: appointment_status.CANCELLED,
        } as any);

        if (appointment.slotId) {
          await manager
            .createQueryBuilder()
            .update(AppointmentSlotEntity)
            .set({
              isBooked: false,
              userId: null,
              status: appointment_status.AVAILABLE,
            })
            .where('id = :id', { id: appointment.slotId })
            .andWhere('isBooked = :isBooked', { isBooked: true })
            .execute();
        }
      });
    } catch (txErr) {
      console.error('Failed to cancel appointment inside transaction:', txErr);
      return res
        .status(500)
        .send({
          message: 'Failed to cancel appointment',
          error: txErr?.message,
        });
    }

    this.events.emitStatusChanged({
      appointmentId: id,
      userId: user.id,
      doctorId: appointment.doctorId,
      clinicId: appointment.clinicId,
      status: 'CANCELLED',
    });

    // Notification event
    this.eventEmitter.emit('appointment.cancelled', {
      eventName: 'appointment.cancelled',
      appointmentId: id,
      patientId: user.id,
      doctorId: appointment.doctorId,
      clinicId: appointment.clinicId,
      channels: [
        NotificationChannel.IN_APP,
        NotificationChannel.PUSH,
        NotificationChannel.SMS,
      ],
      context: {},
      data: { appointmentId: id },
    });

    return res.send({ message: 'Appointment Cancelled Successfully' });
  }

  async bookRecurringAppointment(
    createRecurringPatternDto: CreateRecurringPatternDto,
    req: Request,
    res: Response,
  ) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }
      const doctor = await this.doctorRepository.findByUserId(user.id);
      if (!doctor) {
        return res.status(404).send({ message: 'Doctor not found' });
      }

      // clinicId and branchId are required in the DTO
      if (
        !createRecurringPatternDto.clinicId ||
        !createRecurringPatternDto.branchId
      ) {
        return res
          .status(400)
          .send({ message: 'clinicId and branchId are required' });
      }

      const pattern = await this.recurringAppointmentRepository.createPattern({
        frequency: createRecurringPatternDto.frequency,
        interval: createRecurringPatternDto.interval,
        daysOfWeek: createRecurringPatternDto.daysOfWeek,
        dayOfMonth: createRecurringPatternDto.dayOfMonth,
        endDate: createRecurringPatternDto.endDate,
        timezone: createRecurringPatternDto.timezone,
        clinicId: createRecurringPatternDto.clinicId,
        branchId: createRecurringPatternDto.branchId,
        preferredStartTime: createRecurringPatternDto.preferredStartTime,
        preferredEndTime: createRecurringPatternDto.preferredEndTime,
      });

      const recurringAppointment =
        await this.recurringAppointmentRepository.createRecurringAppointment({
          clinicId: createRecurringPatternDto.clinicId,
          branchId: createRecurringPatternDto.branchId,
          doctorId: doctor.id,
          patternId: pattern.id,
          startDate: createRecurringPatternDto.startDate,
          endDate: createRecurringPatternDto.endDate,
          isActive: createRecurringPatternDto.isActive ?? true,
          userId: user.id,
          appointmentType: 'ONLINE',
          preferredStartTime: createRecurringPatternDto.preferredStartTime,
          preferredEndTime: createRecurringPatternDto.preferredEndTime,
        });

      // Generate first two occurrences immediately
      await this.queue.add('generate-recurring-initial', {
        recurringAppointmentId: recurringAppointment.id,
        count: 2,
      });

      return res.send({
        message: 'Recurring appointment scheduled successfully',
        recurringAppointmentId: recurringAppointment.id,
        patternId: pattern.id,
      });
    } catch (err) {
      console.error('bookRecurringAppointment error:', err);
      return res
        .status(500)
        .send({
          message: 'Failed to book recurring appointment',
          error: err?.message,
        });
    }
  }

  async userCancelRecurringAppointment(
    id: string,
    req: Request,
    res: Response,
  ) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const recurringAppointment =
        await this.recurringAppointmentRepository.findRecurringAppointmentById(
          id,
        );
      if (!recurringAppointment || recurringAppointment.userId !== user.id) {
        return res
          .status(404)
          .send({ message: 'Recurring appointment not found' });
      }

      // Cancel all future appointments in this series
      await this.appointmentRepository.cancelFutureRecurringAppointments(
        recurringAppointment.patternId,
      );

      // Mark recurring appointment as inactive
      await this.recurringAppointmentRepository.updateRecurringAppointment(id, {
        isActive: false,
      });

      return res.send({
        message: 'Recurring appointment cancelled successfully',
      });
    } catch (err) {
      console.error('userCancelRecurringAppointment error:', err);
      return res
        .status(500)
        .send({
          message: 'Failed to cancel recurring appointment',
          error: err?.message,
        });
    }
  }

  async getUserAppointments(
    page: number,
    limit: number,
    status: string,
    req: Request,
    res: Response,
  ) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const skip = (page - 1) * limit;
      let appointments;

      if (status) {
        appointments =
          await this.appointmentRepository.findAppointmentsByUserWithStatus(
            user.id,
            status as appointment_status,
            skip,
            limit,
          );
      } else {
        appointments =
          await this.appointmentRepository.findAppointmentsByUserPaginated(
            user.id,
            skip,
            limit,
          );
      }

      const total = await this.appointmentRepository.countUserAppointments(
        user.id,
        status as appointment_status,
      );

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
      return res
        .status(500)
        .send({
          message: 'Failed to get user appointments',
          error: err?.message,
        });
    }
  }

  async getUpcomingAppointments(limit: number, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const appointments =
        await this.appointmentRepository.findUpcomingAppointmentsByUser(
          user.id,
        );
      const upcoming = appointments.slice(0, limit);

      return res.send({ appointments: upcoming });
    } catch (err) {
      console.error('getUpcomingAppointments error:', err);
      return res
        .status(500)
        .send({
          message: 'Failed to get upcoming appointments',
          error: err?.message,
        });
    }
  }

  async getAppointmentById(id: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const appointment =
        await this.appointmentRepository.findAppointmentById(id);
      if (!appointment || appointment.userId !== user.id) {
        return res.status(404).send({ message: 'Appointment not found' });
      }

      return res.send({ appointment });
    } catch (err) {
      console.error('getAppointmentById error:', err);
      return res
        .status(500)
        .send({ message: 'Failed to get appointment', error: err?.message });
    }
  }

  async rescheduleAppointment(
    id: string,
    newSlotId: string,
    reason: string,
    req: Request,
    res: Response,
  ) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }
      // perform the reschedule inside a transaction to ensure atomicity
      try {
        await this.dataSource.transaction(async (manager) => {
          // lock and fetch appointment inside transaction
          const apt = await manager
            .createQueryBuilder(AppointmentEntity, 'apt')
            .setLock('pessimistic_write')
            .where('apt.id = :id', { id })
            .getOne();

          if (!apt || apt.userId !== user.id) {
            throw new Error('Appointment not found or permission denied');
          }

          // attempt to book the new slot atomically
          const bookResult = await manager
            .createQueryBuilder()
            .update(AppointmentSlotEntity)
            .set({
              isBooked: true,
              userId: user.id,
              status: appointment_status.BOOKED,
            })
            .where('id = :id', { id: newSlotId })
            .andWhere('isBooked = :isBooked', { isBooked: false })
            .andWhere('isBlocked = :isBlocked', { isBlocked: false })
            .execute();

          if (!bookResult.affected || bookResult.affected === 0) {
            throw new Error('Requested slot is not available');
          }

          // update appointment to reference the new slot
          await manager.update(AppointmentEntity, { id }, {
            slotId: newSlotId,
            rescheduleReason: reason,
          } as any);

          // unbook old slot if present
          if (apt.slotId) {
            await manager
              .createQueryBuilder()
              .update(AppointmentSlotEntity)
              .set({
                isBooked: false,
                userId: null,
                status: appointment_status.AVAILABLE,
              })
              .where('id = :id', { id: apt.slotId })
              .andWhere('isBooked = :isBooked', { isBooked: true })
              .execute();
          }
        });
      } catch (txErr) {
        if (
          (txErr as any).message &&
          (txErr as any).message.includes('permission')
        ) {
          return res.status(404).send({ message: 'Appointment not found' });
        }
        return res
          .status(400)
          .send({
            message: 'Failed to reschedule appointment',
            error: txErr?.message,
          });
      }

      // re-fetch appointment for event payload
      const updated = await this.appointmentRepository.findAppointmentById(id);
      this.events.emitUpdated({
        appointmentId: id,
        userId: user.id,
        doctorId: updated?.doctorId,
        clinicId: updated?.clinicId,
      });

      // Notification event
      this.eventEmitter.emit('appointment.rescheduled', {
        eventName: 'appointment.rescheduled',
        appointmentId: id,
        patientId: user.id,
        doctorId: updated?.doctorId,
        clinicId: updated?.clinicId,
        channels: [
          NotificationChannel.IN_APP,
          NotificationChannel.PUSH,
          NotificationChannel.SMS,
        ],
        context: {},
        data: { appointmentId: id },
      });

      return res.send({ message: 'Appointment rescheduled successfully' });
    } catch (err) {
      console.error('rescheduleAppointment error:', err);
      return res
        .status(500)
        .send({
          message: 'Failed to reschedule appointment',
          error: err?.message,
        });
    }
  }

  async getUserRecurringAppointments(
    page: number,
    limit: number,
    req: Request,
    res: Response,
  ) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const skip = (page - 1) * limit;
      const recurringAppointments =
        await this.recurringAppointmentRepository.findRecurringAppointmentsByUserPaginated(
          user.id,
          skip,
          limit,
        );

      const total =
        await this.recurringAppointmentRepository.countUserRecurringAppointments(
          user.id,
        );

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
      return res
        .status(500)
        .send({
          message: 'Failed to get recurring appointments',
          error: err?.message,
        });
    }
  }

  async getRecurringAppointmentById(id: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const recurringAppointment =
        await this.recurringAppointmentRepository.findRecurringAppointmentById(
          id,
        );
      if (!recurringAppointment || recurringAppointment.userId !== user.id) {
        return res
          .status(404)
          .send({ message: 'Recurring appointment not found' });
      }

      return res.send({ recurringAppointment });
    } catch (err) {
      console.error('getRecurringAppointmentById error:', err);
      return res
        .status(500)
        .send({
          message: 'Failed to get recurring appointment',
          error: err?.message,
        });
    }
  }

  async cancelRecurringAppointment(id: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const recurringAppointment =
        await this.recurringAppointmentRepository.findRecurringAppointmentById(
          id,
        );
      if (!recurringAppointment || recurringAppointment.userId !== user.id) {
        return res
          .status(404)
          .send({ message: 'Recurring appointment not found' });
      }

      await this.recurringAppointmentRepository.updateRecurringAppointment(id, {
        isActive: false,
      });

      return res.send({
        message: 'Recurring appointment series cancelled successfully',
      });
    } catch (err) {
      console.error('cancelRecurringAppointment error:', err);
      return res
        .status(500)
        .send({
          message: 'Failed to cancel recurring appointment series',
          error: err?.message,
        });
    }
  }

  async resumeRecurringAppointment(id: string, req: Request, res: Response) {
    try {
      const user = await this.userRepository.findOneById(req.user.sub);
      if (!user) {
        return res.status(404).send({ message: 'User not found' });
      }

      const recurringAppointment =
        await this.recurringAppointmentRepository.findRecurringAppointmentById(
          id,
        );
      if (!recurringAppointment || recurringAppointment.userId !== user.id) {
        return res
          .status(404)
          .send({ message: 'Recurring appointment not found' });
      }

      await this.recurringAppointmentRepository.updateRecurringAppointment(id, {
        isActive: true,
      });

      // Regenerate future appointments
      await this.queue.add('regenerate-recurring', {
        recurringAppointmentId: id,
      });

      return res.send({
        message: 'Recurring appointment series resumed successfully',
      });
    } catch (err) {
      console.error('resumeRecurringAppointment error:', err);
      return res
        .status(500)
        .send({
          message: 'Failed to resume recurring appointment series',
          error: err?.message,
        });
    }
  }

  async getDoctorAppointments(
    doctorId: string,
    startDate: string,
    endDate: string,
    page: number,
    limit: number,
    res: Response,
  ) {
    try {
      const skip = (page - 1) * limit;
      const start = startDate ? new Date(startDate) : new Date();
      const end = endDate ? new Date(endDate) : new Date();
      end.setDate(end.getDate() + 30);

      const appointments =
        await this.appointmentRepository.findAppointmentsByDoctorAndDateRange(
          doctorId,
          start,
          end,
          skip,
          limit,
        );

      const total =
        await this.appointmentRepository.countAppointmentsByDoctorAndDateRange(
          doctorId,
          start,
          end,
        );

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
      return res
        .status(500)
        .send({
          message: 'Failed to get doctor appointments',
          error: err?.message,
        });
    }
  }

  async getClinicAppointments(
    clinicId: string,
    startDate: string,
    endDate: string,
    page: number,
    limit: number,
    res: Response,
  ) {
    try {
      const skip = (page - 1) * limit;
      const start = startDate ? new Date(startDate) : new Date();
      const end = endDate ? new Date(endDate) : new Date();
      end.setDate(end.getDate() + 30);

      const appointments =
        await this.appointmentRepository.findAppointmentsByClinicAndDateRange(
          clinicId,
          start,
          end,
          skip,
          limit,
        );

      const total =
        await this.appointmentRepository.countAppointmentsByClinicAndDateRange(
          clinicId,
          start,
          end,
        );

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
      return res
        .status(500)
        .send({
          message: 'Failed to get clinic appointments',
          error: err?.message,
        });
    }
  }

  async getDoctorStats(
    doctorId: string,
    startDate: Date,
    endDate: Date,
    res: Response,
  ) {
    try {
      const totalAppointments =
        await this.appointmentRepository.countAppointmentsByDoctorAndDateRange(
          doctorId,
          startDate,
          endDate,
        );

      const completedAppointments =
        await this.appointmentRepository.countAppointmentsByDoctorAndDateRange(
          doctorId,
          startDate,
          endDate,
          [appointment_status.COMPLETED],
        );

      const cancelledAppointments =
        await this.appointmentRepository.countAppointmentsByDoctorAndDateRange(
          doctorId,
          startDate,
          endDate,
          [appointment_status.CANCELLED],
        );
      return res.send({
        totalAppointments,
        completedAppointments,
        cancelledAppointments,
        completionRate:
          totalAppointments > 0
            ? (completedAppointments / totalAppointments) * 100
            : 0,
        cancellationRate:
          totalAppointments > 0
            ? (cancelledAppointments / totalAppointments) * 100
            : 0,
        period: { startDate, endDate },
      });
    } catch (err) {
      console.error('getDoctorStats error:', err);
      return res
        .status(500)
        .send({ message: 'Failed to get doctor stats', error: err?.message });
    }
  }

  async getAvailableSlots(
    clinicId: string,
    doctorId: string,
    date: Date,
    res: Response,
  ) {
    try {
      // Determine branch for doctor within this clinic (prefer association matching clinic)
      let branchId: string | undefined = undefined;
      try {
        const doctor = await this.doctorRepository.findWithBranches(doctorId);
        if (doctor) {
          // prefer primary branch if it belongs to this clinic
          if (
            doctor.primaryBranchId &&
            doctor.primaryBranch?.clinicId === clinicId
          ) {
            branchId = doctor.primaryBranchId;
          } else if (doctor.associations && doctor.associations.length) {
            const assoc = doctor.associations.find(
              (a) => a.branch && a.branch.clinicId === clinicId,
            );
            if (assoc && assoc.branch) branchId = assoc.branch.id;
          }
          // fallback to primaryBranch if nothing matched
          if (!branchId && doctor.primaryBranchId)
            branchId = doctor.primaryBranchId;
        }
      } catch (e) {
        // ignore branch lookup errors and continue with defaults
      }

      // Ensure appointment day and slots exist (use branch settings if available)
      const day = await this.appointmentDayRepository.ensureDayWithSlots(
        doctorId,
        clinicId,
        date,
        branchId,
      );

      if (!day) {
        return res.send({ slots: [], date });
      }

      const slots = await this.appointmentSlotRepository.findSlotsByDay(day.id);
      return res.send({ slots, date });
    } catch (err) {
      console.error('getAvailableSlots error:', err);
      return res
        .status(500)
        .send({
          message: 'Failed to get available slots',
          error: err?.message,
        });
    }
  }

  async getAvailabilitySummary(
    clinicId: string,
    doctorId: string,
    startDate: Date,
    endDate: Date,
    res: Response,
  ) {
    try {
      const summary = await this.calenderService.getAvailabilitySummary(
        clinicId,
        doctorId,
        startDate,
        endDate,
      );
      return res.send(summary);
    } catch (err) {
      console.error('getAvailabilitySummary error:', err);
      return res
        .status(500)
        .send({
          message: 'Failed to get availability summary',
          error: err?.message,
        });
    }
  }
}
