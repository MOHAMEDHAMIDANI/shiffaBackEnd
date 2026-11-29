import { Global, Module } from '@nestjs/common';
import { ClinicQueueModule } from 'src/clinic_queue/clinic_queue.module';
import { TypeOrmModule } from '@nestjs/typeorm';

import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';

// Entities
import { NotificationEntity } from './entity/notification.entity';
import { NotificationPreferenceEntity } from './entity/notification-preference.entity';
import { NotificationQuietHoursEntity } from './entity/notification-quiet-hours.entity';
import { PushDeviceEntity } from './push/push-device.entity';
import { PushService } from './push/push.service';
import { PushController } from './push/push.controller';
import { UserEntity } from 'src/user/entity/user.entity';
import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { ClinicEvent } from 'src/calendar/entities/clinic-event.entity';
import { ClinicEventReminder } from 'src/calendar/entities/clinic-event-reminder.entity';
import { ClinicStaffEntity } from 'src/clinic_staff/entity/clinic_staff.entity';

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

// Worker
import { NotificationDeliveryWorker } from './workers/notification-delivery.worker';

// Gateway & Controllers
import { NotificationGateway } from './notification.gateway';
import { NotificationSseController } from './notification.sse.controller';
import { NotificationController } from './notification.controller';

// Schedulers
import { PrescriptionExpiryScheduler } from './schedulers/prescription-expiry.scheduler';

// Workers
import { CalendarReminderWorker } from './workers/calendar-reminder.worker';

// Listener
import { NotificationListener } from './listeners/notification.listener';

@Global()
@Module({
  imports: [
    TypeOrmModule.forFeature([
      NotificationEntity,
      NotificationPreferenceEntity,
      NotificationQuietHoursEntity,
      PushDeviceEntity,
      UserEntity,
      AppointmentEntity,
      PrescriptionEntity,
      ClinicEvent,
      ClinicEventReminder,
      ClinicStaffEntity,
    ]),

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
    PushService,
    NotificationOrchestrator,
    NotificationPreferenceService,
    NotificationTemplateService,

    // Channels
    InAppChannel,
    EmailChannel,
    SmsChannel,

    // Repositories
    NotificationPreferenceRepository,

    // Worker
    NotificationDeliveryWorker,

    // Gateway
    NotificationGateway,

    // Schedulers
    PrescriptionExpiryScheduler,

    // Workers
    CalendarReminderWorker,

    // Listener
    NotificationListener,
  ],
  controllers: [NotificationController, NotificationSseController, PushController],
  exports: [
    NotificationService,
    PushService,
    NotificationOrchestrator,
    NotificationPreferenceService,
    InAppChannel,
    NotificationGateway,
    EmailChannel,
    SmsChannel,
  ],
})
export class NotificationModule {}
