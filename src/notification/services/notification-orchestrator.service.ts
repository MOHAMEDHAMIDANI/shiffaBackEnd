import { Inject, Injectable, Logger } from '@nestjs/common';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { PgBoss } from 'pg-boss';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  notification_category,
  NotificationChannel,
  notification_priority,
} from 'src/common/enum/all.enum';
import { MemoryCacheService } from 'src/cache/memory-cache.service';
import { NotificationPreferenceService } from './notification-preference.service';
import { NotificationQuietHoursEntity } from '../entity/notification-quiet-hours.entity';
import { NotificationEvent } from '../events/notification-events';
import { UserEntity } from 'src/user/entity/user.entity';
import { currentActorId } from 'src/common/request-actor';
import { isOwnAction } from '../own-action';

@Injectable()
export class NotificationOrchestrator {
  private readonly logger = new Logger(NotificationOrchestrator.name);

  constructor(
    private readonly preferenceService: NotificationPreferenceService,
    @InjectRepository(NotificationQuietHoursEntity)
    private readonly quietHoursRepo: Repository<NotificationQuietHoursEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectPgBoss() private readonly boss: PgBoss,
    private readonly redis: MemoryCacheService,
  ) {}

  /**
   * Main dispatch method. Called by NotificationListener for every domain event.
   */
  async dispatch(event: NotificationEvent): Promise<void> {
    this.logger.debug(
      `[ORCH] Dispatch called for event.type=${event.type}, recipients=${event.recipientIds.join(', ')}`,
    );

    const actorId = currentActorId();
    for (const recipientId of event.recipientIds) {
      // Never tell someone what they just did themselves.
      if (isOwnAction(event.type, recipientId, actorId)) {
        this.logger.debug(`[ORCH] ${event.type}: own action of ${recipientId}, not notified`);
        continue;
      }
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
    // 1. Load user preferences
    const pref = await this.preferenceService.getForUser(
      recipientId,
      event.category,
    );

    // 2. Check quiet hours
    const quietHours = await this.getQuietHours(recipientId);
    const isQuietTime = this.isInQuietPeriod(quietHours);

    // 3. Resolve channels based on prefs + quiet hours
    const channels = this.preferenceService.resolveChannels(
      pref,
      event.channels,
      isQuietTime,
    );

    if (channels.length === 0) {
      this.logger.debug(
        `No channels enabled for ${recipientId}, category ${event.category}`,
      );
      return;
    }

    if (isQuietTime && event.priority !== notification_priority.URGENT) {
      this.logger.debug(
        `Quiet hours for ${recipientId}, skipping non-urgent notification`,
      );
      return;
    }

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

    // 4. Resolve contact info if needed
    let email = event.data?.email;
    let phoneNumber = event.data?.phoneNumber;

    if (!email || !phoneNumber) {
      const user = await this.userRepo.findOne({
        where: { id: recipientId },
        select: ['id', 'email', 'phoneNumber'],
      });
      if (user) {
        if (!email) email = user.email;
        if (!phoneNumber) phoneNumber = user.phoneNumber;
      }
    }

    // 5. Enqueue one job per channel
    for (const channel of channels) {
      const jobData = {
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
      };

      // Mass mailings use their own paced queue: they must not hold up the
      // transactional notifications (results, appointments…) behind them.
      if (event.bulk && channel === NotificationChannel.EMAIL) {
        await this.boss.send('notification-bulk', jobData, {
          retryLimit: 2,
          retryDelay: 600,
        });
        continue;
      }

      // Send job to pg-boss queue
      await this.boss.send('notification-delivery', jobData, {
        priority: event.priority === notification_priority.URGENT ? 20 : event.priority === notification_priority.HIGH ? 10 : 1,
        retryLimit: 3,
        retryDelay: 300,
      });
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
      try {
        return JSON.parse(cached);
      } catch (e) {
        this.logger.warn(`Failed to parse quiet hours cache for ${userId}`);
      }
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

    if (!start || !end) return false;

    // Handle overnight ranges (e.g., 22:00 → 07:00)
    if (start > end) {
      return currentTime >= start || currentTime < end;
    }
    return currentTime >= start && currentTime < end;
  }
}
