import { Global, Module } from '@nestjs/common';
import { WorkingHoursService } from './working-hours.service';

/** One working-hours rule for appointments and queues (see WorkingHoursService). */
@Global()
@Module({
  providers: [WorkingHoursService],
  exports: [WorkingHoursService],
})
export class WorkingHoursModule {}
