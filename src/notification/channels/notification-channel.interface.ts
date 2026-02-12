import { notification_category, NotificationChannel } from 'src/common/enum/all.enum';

export interface ChannelPayload {
  notificationId: string;
  userId: string;
  title: string;
  message: string;
  category: notification_category;
  data?: Record<string, any>;
  // Channel-specific fields
  deviceTokens?: string[];
  email?: string;
  phoneNumber?: string;
  htmlBody?: string;
}

export interface DeliveryResult {
  success: boolean;
  channel: NotificationChannel;
  error?: string;
  metadata?: Record<string, any>;
}

export interface INotificationChannel {
  channel: NotificationChannel;
  send(payload: ChannelPayload): Promise<DeliveryResult>;
}
