import { Module, forwardRef } from '@nestjs/common';
import { RealtimeBroker } from './realtime.broker';
import { RealtimeSubscriber } from './realtime.subscriber';
import { AppointmentModule } from 'src/appointment/appointment.module';

@Module({
  imports: [forwardRef(() => AppointmentModule)],
  providers: [RealtimeBroker, RealtimeSubscriber],
  exports: [RealtimeBroker],
})
export class RealtimeModule {}


