import { NotificationService } from './notification.service';
import { CreateNotificationDto } from './dto/create-notification.dto';
import { EventPublisher } from 'src/events/event.publisher';

export class NotificationEmitter {
  constructor(
    private readonly notificationService: NotificationService,
    private readonly events: EventPublisher,
  ) {}

  async notifyAndStream(createNotificationDto: CreateNotificationDto) {
    const saved = await this.notificationService.notify(createNotificationDto);
    await this.events.publishNotification(createNotificationDto.userId, saved);
    return saved;
  }
}


