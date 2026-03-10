import { Module, forwardRef } from '@nestjs/common';
import { RealtimeBroker } from './realtime.broker';
import { RealtimeSubscriber } from './realtime.subscriber';
import { AppointmentModule } from 'src/appointment/appointment.module';
import { ClinicQueueModule } from 'src/clinic_queue/clinic_queue.module';

@Module({
  imports: [
    forwardRef(() => AppointmentModule),
    forwardRef(() => ClinicQueueModule),
  ],
  providers: [RealtimeBroker, RealtimeSubscriber],
  exports: [RealtimeBroker],
})
export class RealtimeModule {}
