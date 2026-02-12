import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AppointmentEntity } from '../entity/appointment.entity';
import { AppointmentSlotEntity } from '../entity/appointment_slot.entity';
import { AppointmentDayEntity } from '../entity/appointment-day.entity';
import {
  appointment_status,
  NotificationChannel,
} from 'src/common/enum/all.enum';

/**
 * Scheduled reminder notifications for upcoming appointments.
 *
 * Runs every 5 minutes and emits `appointment.reminder` events
 * for appointments starting within the next 24 hours or 1 hour
 * that haven't already been reminded.
 */
@Injectable()
export class AppointmentReminderScheduler {
  private readonly logger = new Logger(AppointmentReminderScheduler.name);

  constructor(
    @InjectRepository(AppointmentEntity)
    private readonly appointmentRepo: Repository<AppointmentEntity>,
    @InjectRepository(AppointmentSlotEntity)
    private readonly slotRepo: Repository<AppointmentSlotEntity>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /**
   * Every 5 minutes, scan for confirmed/booked appointments
   * whose slot falls within the next 24h or 1h window.
   */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async sendReminders() {
    this.logger.debug('Scanning for appointment reminders…');

    try {
      const now = new Date();
      const oneHourFromNow = new Date(now.getTime() + 60 * 60 * 1000);
      const twentyFourHoursFromNow = new Date(
        now.getTime() + 24 * 60 * 60 * 1000,
      );

      // Find confirmed/booked appointments that haven't been reminded
      const appointments = await this.appointmentRepo.find({
        where: {
          status: In([
            appointment_status.CONFIRMED,
            appointment_status.BOOKED,
          ]),
          reminderSent: false,
        },
        relations: ['slot', 'slot.appointmentDay'],
        take: 200, // Process in batches
      });

      let sent24h = 0;
      let sent1h = 0;

      for (const appointment of appointments) {
        const slotDateTime = this.getSlotDateTime(appointment);
        if (!slotDateTime) continue;

        // Skip appointments in the past
        if (slotDateTime <= now) continue;

        // 1-hour reminder (HIGH priority)
        if (slotDateTime <= oneHourFromNow) {
          this.emitReminder(appointment, slotDateTime, '1h');
          await this.appointmentRepo.update(appointment.id, {
            reminderSent: true,
          });
          sent1h++;
        }
        // 24-hour reminder (NORMAL priority)
        else if (slotDateTime <= twentyFourHoursFromNow) {
          this.emitReminder(appointment, slotDateTime, '24h');
          await this.appointmentRepo.update(appointment.id, {
            reminderSent: true,
          });
          sent24h++;
        }
      }

      if (sent24h > 0 || sent1h > 0) {
        this.logger.log(
          `Sent ${sent24h} 24h-reminders and ${sent1h} 1h-reminders`,
        );
      }
    } catch (err) {
      this.logger.error(
        `Reminder scan failed: ${err.message}`,
        err.stack,
      );
    }
  }

  /**
   * Combine appointment_day.date + appointment_slot.startTime into
   * a single Date object.
   */
  private getSlotDateTime(
    appointment: AppointmentEntity,
  ): Date | null {
    try {
      const slot = appointment.slot;
      if (!slot?.appointmentDay) return null;

      const day = slot.appointmentDay;
      const dateStr =
        day.date instanceof Date
          ? day.date.toISOString().split('T')[0]
          : String(day.date);

      // startTime is stored as "HH:MM:SS"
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
    const timeLeftText =
      window === '1h' ? '1 hour' : '24 hours';

    this.eventEmitter.emit('appointment.reminder', {
      eventName: 'appointment.reminder',
      appointmentId: appointment.id,
      patientId: appointment.userId,
      doctorId: appointment.doctorId,
      clinicId: appointment.clinicId,
      channels:
        window === '1h'
          ? [
              NotificationChannel.IN_APP,
              NotificationChannel.PUSH,
              NotificationChannel.SMS,
            ]
          : [NotificationChannel.IN_APP, NotificationChannel.PUSH],
      context: {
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
