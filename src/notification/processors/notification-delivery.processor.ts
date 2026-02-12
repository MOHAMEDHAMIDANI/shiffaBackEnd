import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationChannel, NotificationStatus } from 'src/common/enum/all.enum';
import { NotificationEntity } from '../entity/notification.entity';
import { InAppChannel } from '../channels/in-app.channel';
import { PushChannel } from '../channels/push.channel';
import { EmailChannel } from '../channels/email.channel';
import { SmsChannel } from '../channels/sms.channel';
import { INotificationChannel, ChannelPayload } from '../channels/notification-channel.interface';
import { UserDeviceRepository } from '../repositories/user-device.repository';

interface DeliveryJobData {
  channel: NotificationChannel;
  recipientId: string;
  type: string;
  category: string;
  title: string;
  message: string;
  data?: Record<string, any>;
  groupKey?: string;
  priority?: string;
  // Resolved by orchestrator or fetched here
  email?: string;
  phoneNumber?: string;
}

@Processor('notification-delivery')
export class NotificationDeliveryProcessor extends WorkerHost {
  private readonly logger = new Logger(NotificationDeliveryProcessor.name);
  private readonly channelMap = new Map<NotificationChannel, INotificationChannel>();

  constructor(
    private readonly inAppChannel: InAppChannel,
    private readonly pushChannel: PushChannel,
    private readonly emailChannel: EmailChannel,
    private readonly smsChannel: SmsChannel,
    private readonly deviceRepo: UserDeviceRepository,
    @InjectRepository(NotificationEntity)
    private readonly notificationRepo: Repository<NotificationEntity>,
  ) {
    super();
    this.channelMap.set(NotificationChannel.IN_APP, this.inAppChannel);
    this.channelMap.set(NotificationChannel.PUSH, this.pushChannel);
    this.channelMap.set(NotificationChannel.EMAIL, this.emailChannel);
    this.channelMap.set(NotificationChannel.SMS, this.smsChannel);
  }

  async process(job: Job<DeliveryJobData>): Promise<void> {
    const { channel, recipientId } = job.data;

    this.logger.debug(
      `Processing ${channel} delivery for ${recipientId} (attempt ${job.attemptsMade + 1})`,
    );

    const channelService = this.channelMap.get(channel);
    if (!channelService) {
      this.logger.error(`Unknown channel: ${channel}`);
      return;
    }

    // Build the payload
    const payload: ChannelPayload = {
      notificationId: job.id || `${Date.now()}-${Math.random().toString(36).substring(7)}`,
      userId: recipientId,
      title: job.data.title,
      message: job.data.message,
      category: job.data.category as any,
      data: job.data.data,
      email: job.data.email,
      phoneNumber: job.data.phoneNumber,
    };

    // For push, fetch device tokens
    if (channel === NotificationChannel.PUSH) {
      payload.deviceTokens = await this.deviceRepo.getActiveTokens(recipientId);
    }

    // Send through the channel
    const result = await channelService.send(payload);

    if (result.success) {
      // Update notification status if it exists
      if (channel === NotificationChannel.IN_APP) {
        await this.notificationRepo.update(
          { id: payload.notificationId },
          {
            status: NotificationStatus.DELIVERED,
            deliveredAt: new Date(),
          },
        );
      }

      this.logger.debug(
        `${channel} delivery succeeded for ${recipientId}`,
      );
    } else {
      this.logger.warn(
        `${channel} delivery failed for ${recipientId}: ${result.error}`,
      );

      // If it's the final attempt, mark as failed
      if (job.attemptsMade + 1 >= (job.opts?.attempts || 3)) {
        if (channel === NotificationChannel.IN_APP) {
          await this.notificationRepo.update(
            { id: payload.notificationId },
            {
              status: NotificationStatus.FAILED,
              failedReason: result.error,
              retryCount: job.attemptsMade + 1,
            },
          );
        }
      }

      // Throw to trigger retry
      throw new Error(result.error || 'Delivery failed');
    }
  }
}
