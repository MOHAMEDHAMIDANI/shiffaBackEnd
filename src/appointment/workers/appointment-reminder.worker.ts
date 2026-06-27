import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { PgBoss, Job } from 'pg-boss';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AppointmentEntity } from '../entity/appointment.entity';
import {
  appointment_status,
  NotificationChannel,
} from 'src/common/enum/all.enum';

interface AppointmentReminderJobData {
  appointmentId: string;
  window: '1h' | '24h';
  scheduledFireTime: number;
}

@Injectable()
export class AppointmentReminderWorker implements OnModuleInit {
  private readonly logger = new Logger(AppointmentReminderWorker.name);

  constructor(
    @InjectPgBoss() private readonly boss: PgBoss,
    @InjectRepository(AppointmentEntity)
    private readonly appointmentRepo: Repository<AppointmentEntity>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async onModuleInit() {
    await this.boss.work('appointment-reminder-1h', async (jobs: any) => {
      const jobArray = Array.isArray(jobs) ? jobs : [jobs];
      for (const job of jobArray) {
        await this.handleJob(job);
      }
    });
    await this.boss.work('appointment-reminder-24h', async (jobs: any) => {
      const jobArray = Array.isArray(jobs) ? jobs : [jobs];
      for (const job of jobArray) {
        await this.handleJob(job);
      }
    });
    this.logger.log(
      'AppointmentReminderWorker initialized for 1h and 24h queues',
    );
  }

  private async handleJob(job: Job<AppointmentReminderJobData>) {
    try {
      const { appointmentId, window, scheduledFireTime } = job.data;

      // 1. Staleness check
      const ageMs = Date.now() - scheduledFireTime;
      if (ageMs > 10 * 60 * 1000) {
        this.logger.warn(
          `Stale appointment reminder job ${job.id} for ${appointmentId} (late by ${Math.round(ageMs / 60000)} mins), skipping.`,
        );
        return;
      }

      // 2. Fresh DB fetch — include doctor.user so we can resolve the UserEntity ID and name
      const appointment = await this.appointmentRepo.findOne({
        where: { id: appointmentId },
        relations: ['slot', 'slot.appointmentDay', 'doctor', 'doctor.user'],
      });

      if (!appointment) {
        this.logger.warn(`Appointment ${appointmentId} not found, skipping.`);
        return;
      }

      // 3. Ensure status is still valid
      const validStatuses = [
        appointment_status.CONFIRMED,
        appointment_status.BOOKED,
      ];
      if (!validStatuses.includes(appointment.status)) {
        this.logger.debug(
          `Appointment ${appointmentId} status is ${appointment.status}, skipping reminder.`,
        );
        return;
      }

      // 4. Ensure the time matches (in case it was rescheduled but singletonKey failed or wasn't used properly)
      const slotDateTime = this.getSlotDateTime(appointment);
      if (!slotDateTime) {
        this.logger.warn(
          `Appointment ${appointmentId} has invalid slot date time.`,
        );
        return;
      }

      // Re-calculate when this reminder was supposed to fire based on the CURRENT slot time
      const expectedFireTimeMs =
        window === '1h'
          ? slotDateTime.getTime() - 60 * 60 * 1000
          : slotDateTime.getTime() - 24 * 60 * 60 * 1000;

      // If the expected fire time based on the DB slot is significantly different from what we were scheduled for,
      // it means the appointment was rescheduled and we are processing a stale job.
      if (Math.abs(expectedFireTimeMs - scheduledFireTime) > 60_000) {
        this.logger.debug(
          `Appointment ${appointmentId} slot time changed. Ignoring stale job.`,
        );
        return;
      }

      // 5. Emit the reminder event
      this.emitReminder(appointment, slotDateTime, window);

      // 6. Mark as sent (optional if you want to keep the flag)
      await this.appointmentRepo.update(appointment.id, {
        reminderSent: true,
      });

      this.logger.log(
        `Sent ${window} reminder for appointment ${appointmentId}`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to process appointment reminder job ${job.id}: ${error.message}`,
        error.stack,
      );
      throw error;
    }
  }

  private getSlotDateTime(appointment: AppointmentEntity): Date | null {
    try {
      const slot = appointment.slot;
      if (!slot?.appointmentDay) return null;

      const day = slot.appointmentDay;
      const dateStr =
        day.date instanceof Date
          ? day.date.toISOString().split('T')[0]
          : String(day.date);

      const combined = new Date(`${dateStr}T${slot.startTime}`);
      return isNaN(combined.getTime()) ? null : combined;
    } catch {
      return null;
    }
  }

  private emitReminder(
    appointment: AppointmentEntity,
    slotDateTime: Date,
    window: '1h' | '24h',
  ) {
    const timeLeftText = window === '1h' ? '1 hour' : '24 hours';

    // Resolve doctorName and the doctor's UserEntity ID
    const doctorUser = appointment.doctor?.user;
    const doctorName = doctorUser
      ? `${doctorUser.firstName || ''} ${doctorUser.lastName || ''}`.trim()
      : 'Doctor';
    const doctorUserId = doctorUser?.id || appointment.doctorId;

    this.eventEmitter.emit('appointment.reminder', {
      eventName: 'appointment.reminder',
      appointmentId: appointment.id,
      patientId: appointment.userId,
      doctorId: doctorUserId,
      clinicId: appointment.clinicId,
      channels:
        window === '1h'
          ? [NotificationChannel.IN_APP, NotificationChannel.SMS]
          : [NotificationChannel.IN_APP],
      context: {
        doctorName,
        date: slotDateTime.toISOString().split('T')[0],
        time: slotDateTime.toTimeString().slice(0, 5),
        timeLeft: timeLeftText,
      },
      data: {
        appointmentId: appointment.id,
        reminderWindow: window,
      },
    });
  }
}
