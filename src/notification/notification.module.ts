import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';

// Entities
import { NotificationEntity } from './entity/notification.entity';
import { NotificationPreferenceEntity } from './entity/notification-preference.entity';
import { UserDeviceEntity } from './entity/user-device.entity';
import { NotificationQuietHoursEntity } from './entity/notification-quiet-hours.entity';
import { UserEntity } from 'src/user/entity/user.entity';

// Services
import { NotificationService } from './services/notification.service';
import { NotificationOrchestrator } from './services/notification-orchestrator.service';
import { NotificationPreferenceService } from './services/notification-preference.service';
import { NotificationTemplateService } from './services/notification-template.service';

// Channels
import { InAppChannel } from './channels/in-app.channel';
import { PushChannel } from './channels/push.channel';
import { EmailChannel } from './channels/email.channel';
import { SmsChannel } from './channels/sms.channel';

// Repositories
import { NotificationPreferenceRepository } from './repositories/notification-preference.repository';
import { UserDeviceRepository } from './repositories/user-device.repository';

// Processor
import { NotificationDeliveryProcessor } from './processors/notification-delivery.processor';

// Gateway & Controllers
import { NotificationGateway } from './notification.gateway';
import { NotificationSseController } from './notification.sse.controller';
import { NotificationController } from './notification.controller';

// Listener
import { NotificationListener } from './listeners/notification.listener';

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      NotificationEntity,
      NotificationPreferenceEntity,
      UserDeviceEntity,
      NotificationQuietHoursEntity,
      UserEntity,
    ]),
    BullModule.registerQueue({
      name: 'notification-delivery',
    }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('ACCESS_TOKEN_SECRET'),
      }),
    }),
  ],
  providers: [
    // Services
    NotificationService,
    NotificationOrchestrator,
    NotificationPreferenceService,
    NotificationTemplateService,

    // Channels
    InAppChannel,
    PushChannel,
    EmailChannel,
    SmsChannel,

    // Repositories
    NotificationPreferenceRepository,
    UserDeviceRepository,

    // Processor
    NotificationDeliveryProcessor,

    // Gateway
    NotificationGateway,

    // Listener
    NotificationListener,
  ],
  controllers: [NotificationController, NotificationSseController],
  exports: [
    NotificationService,
    NotificationOrchestrator,
    NotificationPreferenceService,
    UserDeviceRepository,
  ],
})
export class NotificationModule {}


