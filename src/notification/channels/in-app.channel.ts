import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationChannel } from 'src/common/enum/all.enum';
import {
  ChannelPayload,
  DeliveryResult,
  INotificationChannel,
} from './notification-channel.interface';
import { NotificationEntity } from '../entity/notification.entity';
import { NotificationGateway } from '../notification.gateway';
import { pushSseToUser } from '../notification.sse.controller';

@Injectable()
export class InAppChannel implements INotificationChannel {
  channel = NotificationChannel.IN_APP;
  private readonly logger = new Logger(InAppChannel.name);

  constructor(
    @InjectRepository(NotificationEntity)
    private readonly notificationRepo: Repository<NotificationEntity>,
    private readonly notificationGateway: NotificationGateway,
  ) {}

  async send(payload: ChannelPayload): Promise<DeliveryResult> {
    try {
      // 1. Persist notification to DB (let PrimaryGeneratedColumn('uuid') generate the id)
      const notification = this.notificationRepo.create({
        userId: payload.userId,
        type: payload.category,
        category: payload.category,
        channel: NotificationChannel.IN_APP,
        title: payload.title,
        message: payload.message,
        data: payload.data,
      });
      const saved = await this.notificationRepo.save(notification);
      // Store the real UUID so the processor can reference it
      payload.notificationId = saved.id;

      // 2. Push via WebSocket (primary)
      this.notificationGateway.emitToUser(payload.userId, 'notification:new', {
        id: saved.id,
        title: payload.title,
        message: payload.message,
        category: payload.category,
        data: payload.data,
        createdAt: new Date(),
      });

      // 3. Push via SSE (fallback)
      pushSseToUser(payload.userId, {
        type: 'notification',
        notification: {
          id: saved.id,
          title: payload.title,
          message: payload.message,
          category: payload.category,
          data: payload.data,
        },
      });

      return {
        success: true,
        channel: NotificationChannel.IN_APP,
        metadata: { notificationId: saved.id },
      };
    } catch (error) {
      this.logger.error(
        `In-App delivery failed for user ${payload.userId}: ${error.message}`,
        error.stack,
      );
      return {
        success: false,
        channel: NotificationChannel.IN_APP,
        error: error.message,
      };
    }
  }
}
