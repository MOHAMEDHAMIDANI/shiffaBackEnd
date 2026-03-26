import { Module, forwardRef } from '@nestjs/common';
import { RealtimeBroker } from './realtime.broker';
import { RealtimeSubscriber } from './realtime.subscriber';
import { AppointmentModule } from 'src/appointment/appointment.module';
import { ClinicQueueModule } from 'src/clinic_queue/clinic_queue.module';
import { NotificationModule } from 'src/notification/notification.module';

@Module({
  imports: [
    forwardRef(() => AppointmentModule),
    forwardRef(() => ClinicQueueModule),
    forwardRef(() => NotificationModule),
  ],
  providers: [RealtimeBroker, RealtimeSubscriber],
  exports: [RealtimeBroker],
})
export class RealtimeModule {}
