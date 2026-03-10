import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { NotificationChannel } from 'src/common/enum/all.enum';
import {
  ChannelPayload,
  DeliveryResult,
  INotificationChannel,
} from './notification-channel.interface';
import { UserDeviceEntity } from '../entity/user-device.entity';
import * as admin from 'firebase-admin';

@Injectable()
export class PushChannel implements INotificationChannel, OnModuleInit {
  channel = NotificationChannel.PUSH;
  private readonly logger = new Logger(PushChannel.name);
  private firebaseApp: admin.app.App | null = null;

  constructor(
    private readonly configService: ConfigService,
    @InjectRepository(UserDeviceEntity)
    private readonly deviceRepo: Repository<UserDeviceEntity>,
  ) {}

  onModuleInit() {
    try {
      const projectId = this.configService.get<string>('FIREBASE_PROJECT_ID');
      const clientEmail = this.configService.get<string>(
        'FIREBASE_CLIENT_EMAIL',
      );
      const privateKey = this.configService.get<string>('FIREBASE_PRIVATE_KEY');

      if (projectId && clientEmail && privateKey) {
        this.firebaseApp = admin.initializeApp({
          credential: admin.credential.cert({
            projectId,
            clientEmail,
            privateKey: privateKey.replace(/\\n/g, '\n'),
          }),
        });
        this.logger.log('Firebase Admin SDK initialized');
      } else {
        this.logger.warn(
          'Firebase credentials not configured — push notifications disabled',
        );
      }
    } catch (error) {
      if (error.code === 'app/duplicate-app') {
        this.firebaseApp = admin.app();
      } else {
        this.logger.error('Firebase init failed', error.stack);
      }
    }
  }

  async send(payload: ChannelPayload): Promise<DeliveryResult> {
    if (!this.firebaseApp) {
      return {
        success: false,
        channel: NotificationChannel.PUSH,
        error: 'Firebase not configured',
      };
    }

    try {
      // Fetch active device tokens
      const tokens = payload.deviceTokens?.length
        ? payload.deviceTokens
        : await this.getActiveTokens(payload.userId);

      if (!tokens.length) {
        return {
          success: false,
          channel: NotificationChannel.PUSH,
          error: 'No active device tokens',
        };
      }

      const message: admin.messaging.MulticastMessage = {
        tokens,
        notification: {
          title: payload.title,
          body: payload.message,
        },
        data: {
          notificationId: payload.notificationId,
          category: payload.category,
          ...(payload.data
            ? Object.fromEntries(
                Object.entries(payload.data).map(([k, v]) => [
                  k,
                  typeof v === 'string' ? v : JSON.stringify(v),
                ]),
              )
            : {}),
        },
        android: {
          priority: 'high',
          notification: {
            channelId: 'shiffa_notifications',
            sound: 'default',
          },
        },
        apns: {
          payload: {
            aps: {
              sound: 'default',
              badge: 1,
            },
          },
        },
      };

      const response = await admin.messaging().sendEachForMulticast(message);

      // Deactivate invalid tokens
      if (response.failureCount > 0) {
        await this.handleFailedTokens(tokens, response.responses);
      }

      return {
        success: response.successCount > 0,
        channel: NotificationChannel.PUSH,
        metadata: {
          successCount: response.successCount,
          failureCount: response.failureCount,
          totalTokens: tokens.length,
        },
        error:
          response.failureCount > 0
            ? `${response.failureCount}/${tokens.length} tokens failed`
            : undefined,
      };
    } catch (error) {
      this.logger.error(
        `Push delivery failed for user ${payload.userId}: ${error.message}`,
        error.stack,
      );
      return {
        success: false,
        channel: NotificationChannel.PUSH,
        error: error.message,
      };
    }
  }

  private async getActiveTokens(userId: string): Promise<string[]> {
    const devices = await this.deviceRepo.find({
      where: { userId, isActive: true },
      select: ['deviceToken'],
    });
    return devices.map((d) => d.deviceToken);
  }

  private async handleFailedTokens(
    tokens: string[],
    responses: admin.messaging.SendResponse[],
  ) {
    const invalidTokens: string[] = [];

    responses.forEach((resp, idx) => {
      if (
        resp.error &&
        (resp.error.code === 'messaging/registration-token-not-registered' ||
          resp.error.code === 'messaging/invalid-registration-token')
      ) {
        invalidTokens.push(tokens[idx]);
      }
    });

    if (invalidTokens.length > 0) {
      await this.deviceRepo
        .createQueryBuilder()
        .update()
        .set({ isActive: false })
        .where('deviceToken IN (:...tokens)', { tokens: invalidTokens })
        .execute();
      this.logger.warn(
        `Deactivated ${invalidTokens.length} invalid device tokens`,
      );
    }
  }
}
