import { Inject, Injectable, Logger } from '@nestjs/common';
import { notification_category, NotificationChannel } from 'src/common/enum/all.enum';
import { NotificationPreferenceRepository } from '../repositories/notification-preference.repository';
import { NotificationPreferenceEntity } from '../entity/notification-preference.entity';
import { UpdatePreferenceItemDto } from '../dto/notification-preference.dto';
import { REDIS_CLIENTS } from 'src/redis/redis.module';
import { Redis } from 'ioredis';

const CACHE_TTL = 300; // 5 minutes
const CACHE_PREFIX = 'notif:prefs:';

@Injectable()
export class NotificationPreferenceService {
  private readonly logger = new Logger(NotificationPreferenceService.name);

  constructor(
    private readonly prefRepo: NotificationPreferenceRepository,
    @Inject(REDIS_CLIENTS.CACHE) private readonly redis: Redis,
  ) {}

  /**
   * Get preference for a user + category, with Redis caching.
   * Returns defaults if no preference exists.
   */
  async getForUser(
    userId: string,
    category: notification_category,
  ): Promise<NotificationPreferenceEntity> {
    const cacheKey = `${CACHE_PREFIX}${userId}:${category}`;

    // Check cache
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    // Get or create default
    const pref = await this.prefRepo.getOrCreateDefault(userId, category);

    // Cache it
    await this.redis.setex(cacheKey, CACHE_TTL, JSON.stringify(pref));

    return pref;
  }

  /**
   * Get all preferences for a user.
   */
  async getAllForUser(
    userId: string,
  ): Promise<NotificationPreferenceEntity[]> {
    return this.prefRepo.findAllForUser(userId);
  }

  /**
   * Update preferences (bulk upsert). Invalidates cache.
   */
  async updatePreferences(
    userId: string,
    preferences: UpdatePreferenceItemDto[],
  ): Promise<NotificationPreferenceEntity[]> {
    const result = await this.prefRepo.upsert(userId, preferences);

    // Invalidate cache for updated categories
    for (const pref of preferences) {
      const cacheKey = `${CACHE_PREFIX}${userId}:${pref.category}`;
      await this.redis.del(cacheKey);
    }

    return result;
  }

  /**
   * Resolve which channels should be used based on user preferences.
   */
  resolveChannels(
    pref: NotificationPreferenceEntity,
    requestedChannels: NotificationChannel[],
    isQuietTime: boolean,
  ): NotificationChannel[] {
    const channels: NotificationChannel[] = [];

    // In-App always delivers, even in quiet hours
    if (pref.inAppEnabled && requestedChannels.includes(NotificationChannel.IN_APP)) {
      channels.push(NotificationChannel.IN_APP);
    }

    // Push: skip during quiet hours
    if (
      pref.pushEnabled &&
      requestedChannels.includes(NotificationChannel.PUSH) &&
      !isQuietTime
    ) {
      channels.push(NotificationChannel.PUSH);
    }

    // Email: delivered regardless of quiet hours (async by nature)
    if (
      pref.emailEnabled &&
      requestedChannels.includes(NotificationChannel.EMAIL)
    ) {
      channels.push(NotificationChannel.EMAIL);
    }

    // SMS: skip during quiet hours
    if (
      pref.smsEnabled &&
      requestedChannels.includes(NotificationChannel.SMS) &&
      !isQuietTime
    ) {
      channels.push(NotificationChannel.SMS);
    }

    return channels;
  }
}
