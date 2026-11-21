import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationEntity } from '../entity/notification.entity';
import { ListNotificationsQueryDto } from '../dto/list-notifications-query.dto';
import { notification_category } from 'src/common/enum/all.enum';

export interface PaginatedNotifications {
  items: NotificationEntity[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface UnreadCountResult {
  total: number;
  byCategory: Record<string, number>;
}

@Injectable()
export class NotificationService {
  constructor(
    @InjectRepository(NotificationEntity)
    private readonly repo: Repository<NotificationEntity>,
  ) {}

  /**
   * List notifications with pagination and filtering.
   */
  async list(
    userId: string,
    query: ListNotificationsQueryDto = {},
  ): Promise<PaginatedNotifications> {
    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const qb = this.repo
      .createQueryBuilder('n')
      .where('n.userId = :userId', { userId })
      .orderBy('n.createdAt', 'DESC')
      .skip(skip)
      .take(limit);

    if (query.category) {
      qb.andWhere('n.category = :category', { category: query.category });
    }

    if (query.categories?.length) {
      qb.andWhere('n.category IN (:...categories)', {
        categories: query.categories,
      });
    }

    if (query.type) {
      qb.andWhere('n.type = :type', { type: query.type });
    }

    if (query.isRead !== undefined) {
      qb.andWhere('n.isRead = :isRead', { isRead: query.isRead });
    }

    const [items, total] = await qb.getManyAndCount();

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  /**
   * Get unread count with per-category breakdown.
   */
  async getUnreadCount(userId: string): Promise<UnreadCountResult> {
    const results = await this.repo
      .createQueryBuilder('n')
      .select('n.category', 'category')
      .addSelect('COUNT(*)', 'count')
      .where('n.userId = :userId', { userId })
      .andWhere('n.isRead = false')
      .groupBy('n.category')
      .getRawMany();

    const byCategory: Record<string, number> = {};
    let total = 0;

    for (const row of results) {
      const count = parseInt(row.count, 10);
      byCategory[row.category] = count;
      total += count;
    }

    return { total, byCategory };
  }

  /**
   * Mark a single notification as read.
   */
  async markRead(id: string, userId: string): Promise<NotificationEntity> {
    const notification = await this.repo.findOne({
      where: { id, userId },
    });
    if (!notification) throw new NotFoundException('Notification not found');

    notification.isRead = true;
    notification.readAt = new Date();
    return this.repo.save(notification);
  }

  /**
   * Mark all notifications as read, optionally filtered by category.
   */
  async markAllRead(
    userId: string,
    category?: notification_category,
    categories?: notification_category[],
  ): Promise<{ affected: number }> {
    const qb = this.repo
      .createQueryBuilder()
      .update(NotificationEntity)
      .set({ isRead: true, readAt: new Date() })
      .where('userId = :userId', { userId })
      .andWhere('isRead = false');

    if (category) {
      qb.andWhere('category = :category', { category });
    }
    const valid = (categories || []).filter((c) =>
      Object.values(notification_category).includes(c),
    );
    if (valid.length) {
      qb.andWhere('category IN (:...categories)', { categories: valid });
    }

    const result = await qb.execute();
    return { affected: result.affected || 0 };
  }

  /**
   * Soft-delete / dismiss a notification.
   */
  async dismiss(id: string, userId: string): Promise<void> {
    const result = await this.repo.delete({ id, userId });
    if (result.affected === 0) {
      throw new NotFoundException('Notification not found');
    }
  }

  /**
   * Find a single notification by ID.
   */
  async findById(id: string): Promise<NotificationEntity | null> {
    return this.repo.findOne({ where: { id } });
  }

  /**
   * Create a notification record (used by InAppChannel).
   */
  async create(data: Partial<NotificationEntity>): Promise<NotificationEntity> {
    const entity = this.repo.create(data);
    return this.repo.save(entity);
  }

  /**
   * Update notification status (used by delivery processor).
   */
  async updateStatus(
    id: string,
    updates: Partial<NotificationEntity>,
  ): Promise<void> {
    await this.repo.update(id, updates);
  }
}
