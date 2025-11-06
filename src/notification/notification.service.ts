import { Injectable } from '@nestjs/common';
import { NotificationRepository } from './notification.repository';
import { CreateNotificationDto } from './dto/create-notification.dto';
import { NotificationEntity } from './entity/notification.entity';

@Injectable()
export class NotificationService {
    constructor(private readonly notifications: NotificationRepository) {}

    async notify(createNotificationDto: CreateNotificationDto): Promise<NotificationEntity> {
        return this.notifications.create(createNotificationDto);
    }

    async markRead(id: string): Promise<NotificationEntity> {
        return this.notifications.markRead(id);
    }

    async list(userId: string): Promise<NotificationEntity[]> {
        return this.notifications.findForUser(userId);
    }
}


