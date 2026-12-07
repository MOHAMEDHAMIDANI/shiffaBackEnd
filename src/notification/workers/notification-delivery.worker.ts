import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  NotificationChannel,
  NotificationStatus,
} from 'src/common/enum/all.enum';
import { NotificationEntity } from '../entity/notification.entity';
import { InAppChannel } from '../channels/in-app.channel';
import { EmailChannel } from '../channels/email.channel';
import { SmsChannel } from '../channels/sms.channel';
import {
  INotificationChannel,
  ChannelPayload,
} from '../channels/notification-channel.interface';
import { PgBoss } from 'pg-boss';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';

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
  email?: string;
  phoneNumber?: string;
}

/** Pause after each bulk email (≈2 per second). */
const BULK_EMAIL_PAUSE_MS = 500;

@Injectable()
export class NotificationDeliveryWorker implements OnModuleInit {
  private readonly logger = new Logger(NotificationDeliveryWorker.name);
  private readonly channelMap = new Map<
    NotificationChannel,
    INotificationChannel
  >();

  constructor(
    private readonly inAppChannel: InAppChannel,
    private readonly emailChannel: EmailChannel,
    private readonly smsChannel: SmsChannel,
    @InjectRepository(NotificationEntity)
    private readonly notificationRepo: Repository<NotificationEntity>,
    @InjectPgBoss() private readonly boss: PgBoss,
  ) {
    this.channelMap.set(NotificationChannel.IN_APP, this.inAppChannel);
    this.channelMap.set(NotificationChannel.EMAIL, this.emailChannel);
    this.channelMap.set(NotificationChannel.SMS, this.smsChannel);
  }

  async onModuleInit() {
    this.logger.log('Registering pg-boss worker for notification-delivery');
    await this.boss.work('notification-delivery', async (jobs: any[]) => {
      for (const job of jobs) {
        await this.process(job);
      }
    });

    // Mass mailings: one at a time, paced (≈2 emails/s) to stay under the mail
    // provider's rate limit. Runs beside the main queue, never in front of it.
    await this.boss.work('notification-bulk', { batchSize: 1, pollingIntervalSeconds: 5 }, async (jobs: any[]) => {
      for (const job of jobs) {
        await this.process(job);
        await new Promise((resolve) => setTimeout(resolve, BULK_EMAIL_PAUSE_MS));
      }
    });
  }

  private async process(job: {
    id: string;
    data: DeliveryJobData;
  }): Promise<void> {
    const { channel, recipientId } = job.data;

    this.logger.debug(
      `Processing ${channel} delivery for ${recipientId} (pg-boss job ID: ${job.id})`,
    );

    const channelService = this.channelMap.get(channel);
    if (!channelService) {
      this.logger.error(`Unknown channel: ${channel}`);
      return;
    }

    const payload: ChannelPayload = {
      notificationId: job.id,
      userId: recipientId,
      title: job.data.title,
      message: job.data.message,
      category: job.data.category as any,
      type: job.data.type,
      data: job.data.data,
      email: job.data.email,
      phoneNumber: job.data.phoneNumber,
    };

    const result = await channelService.send(payload);

    if (result.success) {
      if (channel === NotificationChannel.IN_APP) {
        await this.notificationRepo.update(
          { id: payload.notificationId },
          {
            status: NotificationStatus.DELIVERED,
            deliveredAt: new Date(),
          },
        );
      }
      this.logger.debug(`${channel} delivery succeeded for ${recipientId}`);
    } else {
      this.logger.warn(
        `${channel} delivery failed for ${recipientId}: ${result.error}`,
      );

      // pg-boss handles retries based on the throw, so we throw if failed
      throw new Error(result.error || 'Delivery failed');
    }
  }
}
