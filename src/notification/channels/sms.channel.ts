import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationChannel } from 'src/common/enum/all.enum';
import {
  ChannelPayload,
  DeliveryResult,
  INotificationChannel,
} from './notification-channel.interface';

@Injectable()
export class SmsChannel implements INotificationChannel {
  channel = NotificationChannel.SMS;
  private readonly logger = new Logger(SmsChannel.name);
  private twilioClient: any = null;
  private fromNumber: string;

  constructor(private readonly configService: ConfigService) {
    this.initTwilio();
  }

  private initTwilio() {
    const accountSid = this.configService.get<string>('TWILIO_ACCOUNT_SID');
    const authToken = this.configService.get<string>('TWILIO_AUTH_TOKEN');
    this.fromNumber = this.configService.get<string>('TWILIO_PHONE_NUMBER', '');

    if (accountSid && authToken && this.fromNumber) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const twilio = require('twilio');
        this.twilioClient = twilio(
          accountSid.replace(/^["']|["']$/g, ''),
          authToken.replace(/^["']|["']$/g, ''),
        );
        this.logger.log('Twilio SMS client initialized');
      } catch (error) {
        this.logger.error(
          `Failed to initialize Twilio client: ${error.message}`,
        );
      }
    } else {
      const missing = [];
      if (!accountSid) missing.push('TWILIO_ACCOUNT_SID');
      if (!authToken) missing.push('TWILIO_AUTH_TOKEN');
      if (!this.fromNumber) missing.push('TWILIO_PHONE_NUMBER');
      this.logger.warn(
        `Twilio credentials incomplete (${missing.join(', ')}) — SMS notifications disabled`,
      );
    }
  }

  async send(payload: ChannelPayload): Promise<DeliveryResult> {
    if (!this.twilioClient) {
      return {
        success: false,
        channel: NotificationChannel.SMS,
        error: 'Twilio not configured',
      };
    }

    if (!payload.phoneNumber) {
      return {
        success: false,
        channel: NotificationChannel.SMS,
        error: 'No phone number',
      };
    }

    try {
      // Format phone number for Algeria if needed
      const to = this.formatAlgerianNumber(payload.phoneNumber);

      // Truncate message to 160 chars (SMS limit)
      const smsBody = this.truncateMessage(
        `${payload.title}\n${payload.message}`,
        160,
      );

      const message = await this.twilioClient.messages.create({
        body: smsBody,
        from: this.fromNumber,
        to,
      });

      return {
        success: true,
        channel: NotificationChannel.SMS,
        metadata: {
          messageId: message.sid,
          provider: 'Twilio',
          status: message.status,
        },
      };
    } catch (error) {
      this.logger.error(
        `SMS delivery failed for ${payload.phoneNumber}: ${error.message}`,
        error.stack,
      );
      return {
        success: false,
        channel: NotificationChannel.SMS,
        error: error.message,
      };
    }
  }

  /**
   * Format Algerian phone numbers to E.164 format (+213)
   * Input: 0551234567, 551234567, +213551234567
   */
  private formatAlgerianNumber(phone: string): string {
    const cleaned = phone.replace(/[\s\-()]/g, '');
    if (cleaned.startsWith('+')) return cleaned;
    if (cleaned.startsWith('00213')) return '+' + cleaned.slice(2);
    if (cleaned.startsWith('0')) return '+213' + cleaned.slice(1);
    if (cleaned.startsWith('213')) return '+' + cleaned;
    return '+213' + cleaned;
  }

  private truncateMessage(message: string, maxLength: number): string {
    if (message.length <= maxLength) return message;
    return message.substring(0, maxLength - 3) + '...';
  }
}
