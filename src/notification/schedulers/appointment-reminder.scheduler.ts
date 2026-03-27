import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, In } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { appointment_status, NotificationChannel } from 'src/common/enum/all.enum';
import * as dayjs from 'dayjs';

@Injectable()
export class AppointmentReminderScheduler {
  private readonly logger = new Logger(AppointmentReminderScheduler.name);

  constructor(
    @InjectRepository(AppointmentEntity)
    private readonly appointmentRepo: Repository<AppointmentEntity>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /**
   * Runs every hour at the top of the hour.
   * Checks for appointments in the next 24h and 1h.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async handleReminders() {
    this.logger.debug('Running appointment reminder check...');

    const now = dayjs();
    const rangeStart = now.add(50, 'minute').toDate();
    const rangeEnd = now.add(25, 'hour').toDate();

    // Query active appointments that haven't had their "final" reminder sent
    // We'll use the existing reminderSent flag for the 1h (final) reminder
    const appointments = await this.appointmentRepo.find({
      where: {
        status: In([appointment_status.PENDING, appointment_status.CONFIRMED]),
        reminderSent: false,
      },
      relations: ['slot', 'slot.appointmentDay', 'user', 'doctor', 'doctor.user'],
    });

    for (const appt of appointments) {
      if (!appt.slot || !appt.slot.appointmentDay) continue;

      const apptDateTime = dayjs(`${dayjs(appt.slot.appointmentDay.date).format('YYYY-MM-DD')} ${appt.slot.startTime}`);
      const diffMinutes = apptDateTime.diff(now, 'minute');

      // 1. 24h Reminder (In-App + Email)
      if (diffMinutes <= 1445 && diffMinutes >= 1380) { // ~24h (1380m to 1445m)
         this.logger.log(`Dispatching 24h reminder for appointment ${appt.id}`);
         this.emitReminder(appt, '24h');
      } 
      
      // 2. 1h Reminder (In-App + SMS)
      else if (diffMinutes <= 65 && diffMinutes >= 0) { // ~1h (0m to 65m)
         this.logger.log(`Dispatching 1h reminder for appointment ${appt.id}`);
         this.emitReminder(appt, '1h');
         
         // Mark as sent so we don't process it again for the 1h slot
         await this.appointmentRepo.update(appt.id, { reminderSent: true });
      }
    }
  }

  private emitReminder(appt: AppointmentEntity, type: '24h' | '1h') {
    const channels = type === '24h' 
        ? [NotificationChannel.IN_APP, NotificationChannel.EMAIL]
        : [NotificationChannel.IN_APP, NotificationChannel.SMS];

    this.eventEmitter.emit('appointment.reminder', {
      eventName: 'appointment.reminder',
      appointmentId: appt.id,
      patientId: appt.userId,
      doctorId: appt.doctorId,
      channels,
      context: {
        patientName: appt.user ? `${appt.user.firstName} ${appt.user.lastName}` : appt.guestName || 'Patient',
        doctorName: appt.doctor?.user ? `${appt.doctor.user.firstName} ${appt.doctor.user.lastName}` : 'Doctor',
        date: dayjs(appt.slot.appointmentDay.date).format('YYYY-MM-DD'),
        time: appt.slot.startTime.substring(0, 5),
        clinicName: appt.clinic?.name || 'Shiffa Clinic',
        type, // '24h' or '1h'
      },
      data: {
        appointmentId: appt.id,
        type,
      }
    });
  }
}
