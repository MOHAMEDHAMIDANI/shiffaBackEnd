import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationEntity } from './entity/notification.entity';
import { CreateNotificationDto } from './dto/create-notification.dto';
import { UpdateNotificationDto } from './dto/update-notification.dto';

@Injectable()
export class NotificationRepository {
    constructor(
        @InjectRepository(NotificationEntity)
        private readonly notificationRepository: Repository<NotificationEntity>,
    ) { }

    async create(dto: CreateNotificationDto): Promise<NotificationEntity> {
        const entity = this.notificationRepository.create(dto as any);
        return this.notificationRepository.save(entity as any);
    }

    async markRead(id: string): Promise<NotificationEntity> {
        const existing = await this.notificationRepository.findOne({ where: { id } });
        if (!existing) throw new NotFoundException('Notification not found');
        existing.isRead = true;
        existing.readAt = new Date();
        return this.notificationRepository.save(existing);
    }

    async findForUser(userId: string, limit = 50): Promise<NotificationEntity[]> {
        return this.notificationRepository.find({ where: { userId } as any, order: { createdAt: 'DESC' } as any, take: limit });
    }

    async update(id: string, dto: UpdateNotificationDto): Promise<NotificationEntity> {
        const existing = await this.notificationRepository.findOne({ where: { id } });
        if (!existing) throw new NotFoundException('Notification not found');
        Object.assign(existing, dto);
        return this.notificationRepository.save(existing);
    }

    async remove(id: string): Promise<void> {
        await this.notificationRepository.delete(id);
    }
}


