import { Global, Module } from '@nestjs/common';
import { ClinicQueueModule } from 'src/clinic_queue/clinic_queue.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';

// Entities
import { NotificationEntity } from './entity/notification.entity';
import { NotificationPreferenceEntity } from './entity/notification-preference.entity';
import { NotificationQuietHoursEntity } from './entity/notification-quiet-hours.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';

// Services
import { NotificationService } from './services/notification.service';
import { NotificationOrchestrator } from './services/notification-orchestrator.service';
import { NotificationPreferenceService } from './services/notification-preference.service';
import { NotificationTemplateService } from './services/notification-template.service';

// Channels
import { InAppChannel } from './channels/in-app.channel';
import { EmailChannel } from './channels/email.channel';
import { SmsChannel } from './channels/sms.channel';

// Repositories
import { NotificationPreferenceRepository } from './repositories/notification-preference.repository';

// Processor
import { NotificationDeliveryProcessor } from './processors/notification-delivery.processor';

// Gateway & Controllers
import { NotificationGateway } from './notification.gateway';
import { NotificationSseController } from './notification.sse.controller';
import { NotificationController } from './notification.controller';

// Schedulers
import { AppointmentReminderScheduler } from './schedulers/appointment-reminder.scheduler';
import { PrescriptionExpiryScheduler } from './schedulers/prescription-expiry.scheduler';

// Listener
import { NotificationListener } from './listeners/notification.listener';

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      NotificationEntity,
      NotificationPreferenceEntity,
      NotificationQuietHoursEntity,
      UserEntity,
      AppointmentEntity,
      PrescriptionEntity,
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
    ClinicQueueModule,
  ],
  providers: [
    // Services
    NotificationService,
    NotificationOrchestrator,
    NotificationPreferenceService,
    NotificationTemplateService,

    // Channels
    InAppChannel,
    EmailChannel,
    SmsChannel,

    // Repositories
    NotificationPreferenceRepository,

    // Processor
    NotificationDeliveryProcessor,

    // Gateway
    NotificationGateway,

    // Schedulers
    AppointmentReminderScheduler,
    PrescriptionExpiryScheduler,

    // Listener
    NotificationListener,
  ],
  controllers: [NotificationController, NotificationSseController],
  exports: [
    NotificationService,
    NotificationOrchestrator,
    NotificationPreferenceService,
  ],
})
export class NotificationModule {}
