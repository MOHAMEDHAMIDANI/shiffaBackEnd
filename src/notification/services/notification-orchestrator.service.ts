import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Redis } from 'ioredis';
import {
  notification_category,
  NotificationChannel,
} from 'src/common/enum/all.enum';
import { REDIS_CLIENTS } from 'src/redis/redis.module';
import { NotificationPreferenceService } from './notification-preference.service';
import { NotificationQuietHoursEntity } from '../entity/notification-quiet-hours.entity';
import { NotificationEvent } from '../events/notification-events';
import { UserEntity } from 'src/user/entity/user.entity';

@Injectable()
export class NotificationOrchestrator {
  private readonly logger = new Logger(NotificationOrchestrator.name);

  constructor(
    private readonly preferenceService: NotificationPreferenceService,
    @InjectRepository(NotificationQuietHoursEntity)
    private readonly quietHoursRepo: Repository<NotificationQuietHoursEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectQueue('notification-delivery') private readonly deliveryQueue: Queue,
    @Inject(REDIS_CLIENTS.CACHE) private readonly redis: Redis,
  ) {}

  /**
   * Main dispatch method. Called by NotificationListener for every domain event.
   * - Loads user preferences
   * - Checks quiet hours
   * - Deduplicates via groupKey + Redis
   * - Enqueues per channel to BullMQ
   */
  async dispatch(event: NotificationEvent): Promise<void> {
    this.logger.debug(
      `[ORCH] Dispatch called for event.type=${event.type}, recipients=${event.recipientIds.join(', ')}`,
    );
    for (const recipientId of event.recipientIds) {
      try {
        this.logger.debug(`[ORCH] Dispatching to recipientId=${recipientId}`);
        await this.dispatchToRecipient(recipientId, event);
      } catch (error) {
        this.logger.error(
          `[ORCH] Failed to dispatch notification to ${recipientId}: ${error.message}`,
          error.stack,
        );
      }
    }
  }

  private async dispatchToRecipient(
    recipientId: string,
    event: NotificationEvent,
  ): Promise<void> {
    // 1. Load user preferences (Redis-cached)
    const prefs = await this.preferenceService.getForUser(
      recipientId,
      event.category,
    );

    // 2. Check quiet hours
    const quietHours = await this.getQuietHours(recipientId);
    const isQuietTime = this.isInQuietPeriod(quietHours);

    // 3. Dedup check using groupKey
    if (event.groupKey) {
      const dedupKey = `notif:dedup:${recipientId}:${event.groupKey}`;
      const isNew = await this.redis.set(dedupKey, '1', 'EX', 300, 'NX');
      if (!isNew) {
        this.logger.debug(
          `Dedup: skipping duplicate for ${recipientId} (${event.groupKey})`,
        );
        return;
      }
    }

    // 4. Resolve channels based on prefs + quiet hours
    const channels = this.preferenceService.resolveChannels(
      prefs,
      event.channels,
      isQuietTime,
    );

    if (channels.length === 0) {
      this.logger.debug(
        `No channels enabled for ${recipientId}, category ${event.category}`,
      );
      return;
    }

    // 5. Enqueue one job per channel
    // Auto-fetch user contact info for email/SMS channels
    let email = event.data?.email;
    let phoneNumber = event.data?.phoneNumber;

    if (
      (!email || !phoneNumber) &&
      (channels.includes(NotificationChannel.EMAIL) ||
        channels.includes(NotificationChannel.SMS))
    ) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'email', 'phoneNumber'],
      });
      if (user) {
        if (!email) email = user.email;
        if (!phoneNumber) phoneNumber = user.phoneNumber;
      }
    }

    for (const channel of channels) {
      const stableId = event.groupKey || event.data?.appointmentId || event.data?.entityId || event.data?.prescriptionId || event.data?.ticketId || recipientId;
      await this.deliveryQueue.add(
        'deliver',
        {
          channel,
          recipientId,
          type: event.type,
          category: event.category,
          title: event.title,
          message: event.message,
          data: event.data,
          groupKey: event.groupKey,
          priority: event.priority,
          email,
          phoneNumber,
        },
        {
          jobId: `notif-${recipientId}-${event.type}-${channel}-${stableId}`,
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: 100,
          removeOnFail: 50,
          priority: this.getJobPriority(event.priority),
        },
      );
    }

    this.logger.debug(
      `Dispatched ${channels.length} channel(s) for ${recipientId}: [${channels.join(', ')}]`,
    );
  }

  private async getQuietHours(
    userId: string,
  ): Promise<NotificationQuietHoursEntity | null> {
    const cacheKey = `notif:quiet:${userId}`;
    const cached = await this.redis.get(cacheKey);

    if (cached) {
      return JSON.parse(cached);
    }

    const qh = await this.quietHoursRepo.findOne({ where: { userId } });
    if (qh) {
      await this.redis.setex(cacheKey, 300, JSON.stringify(qh));
    }
    return qh;
  }

  private isInQuietPeriod(
    quietHours: NotificationQuietHoursEntity | null,
  ): boolean {
    if (!quietHours || !quietHours.enabled) return false;

    // Check manual DND override
    if (quietHours.dndUntil) {
      if (new Date() < new Date(quietHours.dndUntil)) return true;
    }

    const now = new Date();
    const tz = quietHours.timezone || 'Africa/Algiers';

    // Get current time in user's timezone
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const currentTime = formatter.format(now);

    const start = quietHours.startTime; // e.g., '22:00'
    const end = quietHours.endTime; // e.g., '07:00'

    // Handle overnight ranges (e.g., 22:00 → 07:00)
    if (start > end) {
      return currentTime >= start || currentTime < end;
    }
    return currentTime >= start && currentTime < end;
  }

  private getJobPriority(priority?: string): number {
    switch (priority) {
      case 'URGENT':
        return 1;
      case 'HIGH':
        return 2;
      case 'NORMAL':
        return 3;
      case 'LOW':
        return 4;
      default:
        return 3;
    }
  }
}
