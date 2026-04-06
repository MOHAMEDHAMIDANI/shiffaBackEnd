import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { NotificationOrchestrator } from '../src/notification/services/notification-orchestrator.service';
import { notification_category, NotificationChannel } from '../src/common/enum/all.enum';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const orchestrator = app.get(NotificationOrchestrator);

  // Use a known user ID (I'll need to find one)
  const userId = 'TEST-USER-ID'; 

  console.log('Sending test notification...');
  await orchestrator.dispatch({
    type: 'test.notification',
    category: notification_category.GENERAL_ALERT,
    recipientIds: [userId],
    channels: [NotificationChannel.IN_APP],
    title: '🔔 Test Notification from Script',
    message: 'If you see this, the notification pipeline is working!',
    data: { test: true },
    groupKey: `test:${userId}:${Date.now()}`,
  });

  console.log('Done!');
  await app.close();
}

bootstrap();
