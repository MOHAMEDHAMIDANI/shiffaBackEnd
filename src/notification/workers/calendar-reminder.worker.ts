import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { PgBoss, Job } from 'pg-boss';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicEventReminder } from 'src/calendar/entities/clinic-event-reminder.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { NotificationOrchestrator } from '../services/notification-orchestrator.service';
import { NotificationTemplateService } from '../services/notification-template.service';
import {
  notification_category,
  NotificationChannel,
  notification_priority,
} from 'src/common/enum/all.enum';

interface CalendarReminderJobData {
  reminderId: string;
  scheduledFireTime: number; // to check for staleness
}

@Injectable()
export class CalendarReminderWorker implements OnModuleInit {
  private readonly logger = new Logger(CalendarReminderWorker.name);

  constructor(
    @InjectPgBoss() private readonly boss: PgBoss,
    @InjectRepository(ClinicEventReminder)
    private readonly reminderRepo: Repository<ClinicEventReminder>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly orchestrator: NotificationOrchestrator,
    private readonly templateService: NotificationTemplateService,
  ) {}

  async onModuleInit() {
    await this.boss.work<CalendarReminderJobData>(
      'calendar-reminder',
      async (
        jobs: Job<CalendarReminderJobData> | Job<CalendarReminderJobData>[],
      ) => {
        const jobArray = Array.isArray(jobs) ? jobs : [jobs];
        for (const job of jobArray) {
          await this.handleJob(job);
        }
      },
    );
    this.logger.log('CalendarReminderWorker initialized');
  }

  private async handleJob(job: Job<CalendarReminderJobData>) {
    try {
      if (!job || !job.data) {
        this.logger.warn(
          `Skipping malformed calendar reminder job ${job?.id ?? 'unknown'}: missing job data`,
        );
        return;
      }

      const { reminderId, scheduledFireTime } = job.data;

      if (!reminderId || typeof scheduledFireTime !== 'number') {
        this.logger.warn(
          `Skipping malformed calendar reminder job ${job.id}: invalid payload`,
        );
        return;
      }

      // Staleness check: if job is > 10 mins late, discard it to avoid sending stale alerts (e.g., after server downtime)
      const ageMs = Date.now() - scheduledFireTime;
      if (ageMs > 10 * 60 * 1000) {
        this.logger.warn(
          `Stale calendar reminder job ${job.id} (late by ${Math.round(ageMs / 60000)} mins), skipping.`,
        );
        return;
      }

      // Fresh DB fetch
      const reminder = await this.reminderRepo.findOne({
        where: { id: reminderId },
        relations: ['event', 'event.user'],
      });

      if (!reminder) {
        this.logger.warn(`Reminder ${reminderId} not found, skipping.`);
        return;
      }

      if (!reminder.event) {
        this.logger.warn(
          `Reminder ${reminderId} has no linked event. Deleting orphan reminder and skipping.`,
        );
        await this.reminderRepo.delete(reminderId);
        return;
      }

      if (reminder.reminderSent) {
        this.logger.debug(`Reminder ${reminderId} already sent, skipping.`);
        return;
      }

      const event = reminder.event;
      const user = event?.user;

      if (!user?.id) {
        this.logger.warn(
          `Reminder ${reminder.id}: event ${event?.id} has no user, skipping.`,
        );
        return;
      }

      // Format time left
      const eventStartAt =
        event.startAt instanceof Date ? event.startAt : new Date(event.startAt);

      if (Number.isNaN(eventStartAt.getTime())) {
        this.logger.warn(
          `Reminder ${reminder.id}: event ${event.id} has invalid startAt value, skipping.`,
        );
        return;
      }

      const diffMs = eventStartAt.getTime() - Date.now();
      if (diffMs < 0) {
        this.logger.debug(
          `Event ${event.id} already started, skipping reminder.`,
        );
        return;
      }

      const timeLeft = this.formatTimeLeft(diffMs);

      // Resolve language
      const fullUser = await this.userRepo.findOne({
        where: { id: user.id },
        select: ['id', 'preferredLanguage', 'email', 'phoneNumber', 'role'],
      });

      const lang =
        fullUser?.role === 'DOCTOR'
          ? 'fr'
          : fullUser?.preferredLanguage || 'fr';

      const { title, body } = this.templateService.render(
        'calendar.event.reminder',
        lang,
        {
          eventTitle: event.title,
          timeLeft,
        },
      );

      const channels: NotificationChannel[] = [NotificationChannel.IN_APP];
      if (reminder.method === 'email' && fullUser?.email) {
        channels.push(NotificationChannel.EMAIL);
      }

      await this.orchestrator.dispatch({
        type: 'calendar.event.reminder',
        category: notification_category.CALENDAR_EVENT_REMINDER,
        recipientIds: [user.id],
        channels,
        title,
        message: body,
        data: {
          eventId: event.id,
          eventTitle: event.title,
          eventType: event.type,
          startAt: eventStartAt.toISOString(),
          email: fullUser?.email,
        },
        groupKey: `calendar:${event.id}:reminder:${reminder.id}`,
        priority: notification_priority.HIGH,
      });

      // Mark as sent
      reminder.reminderSent = true;
      await this.reminderRepo.save(reminder);

      this.logger.log(
        `Sent calendar reminder for event "${event.title}" to user ${user.id}`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to process calendar reminder job ${job.id}: ${error.message}`,
        error.stack,
      );
      throw error; // Let pg-boss retry or fail it
    }
  }

  private formatTimeLeft(diffMs: number): string {
    const minutes = Math.round(diffMs / 60_000);
    if (minutes < 60) return `${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const remainingMin = minutes % 60;
    if (hours < 24) {
      return remainingMin > 0 ? `${hours}h ${remainingMin}min` : `${hours}h`;
    }
    const days = Math.floor(hours / 24);
    return `${days}j`;
  }
}
