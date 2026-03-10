import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationPreferenceEntity } from '../entity/notification-preference.entity';
import { notification_category } from 'src/common/enum/all.enum';
import { UpdatePreferenceItemDto } from '../dto/notification-preference.dto';

@Injectable()
export class NotificationPreferenceRepository {
  constructor(
    @InjectRepository(NotificationPreferenceEntity)
    private readonly repo: Repository<NotificationPreferenceEntity>,
  ) {}

  async findByUserAndCategory(
    userId: string,
    category: notification_category,
  ): Promise<NotificationPreferenceEntity | null> {
    return this.repo.findOne({ where: { userId, category } });
  }

  async findAllForUser(
    userId: string,
  ): Promise<NotificationPreferenceEntity[]> {
    return this.repo.find({
      where: { userId },
      order: { category: 'ASC' },
    });
  }

  async upsert(
    userId: string,
    preferences: UpdatePreferenceItemDto[],
  ): Promise<NotificationPreferenceEntity[]> {
    const results: NotificationPreferenceEntity[] = [];

    for (const pref of preferences) {
      let existing = await this.repo.findOne({
        where: { userId, category: pref.category },
      });

      if (existing) {
        if (pref.inAppEnabled !== undefined)
          existing.inAppEnabled = pref.inAppEnabled;
        if (pref.pushEnabled !== undefined)
          existing.pushEnabled = pref.pushEnabled;
        if (pref.emailEnabled !== undefined)
          existing.emailEnabled = pref.emailEnabled;
        if (pref.smsEnabled !== undefined) existing.smsEnabled = pref.smsEnabled;
        existing = await this.repo.save(existing);
        results.push(existing);
      } else {
        const entity = this.repo.create({
          userId,
          category: pref.category,
          inAppEnabled: pref.inAppEnabled ?? true,
          pushEnabled: pref.pushEnabled ?? true,
          emailEnabled: pref.emailEnabled ?? true,
          smsEnabled: pref.smsEnabled ?? false,
        });
        results.push(await this.repo.save(entity));
      }
    }

    return results;
  }

  async getOrCreateDefault(
    userId: string,
    category: notification_category,
  ): Promise<NotificationPreferenceEntity> {
    let pref = await this.repo.findOne({ where: { userId, category } });
    if (!pref) {
      pref = this.repo.create({
        userId,
        category,
        inAppEnabled: true,
        pushEnabled: true,
        emailEnabled: true,
        smsEnabled: false,
      });
      pref = await this.repo.save(pref);
    }
    return pref;
  }
}
