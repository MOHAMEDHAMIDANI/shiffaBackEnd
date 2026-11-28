import { Global, Module } from '@nestjs/common';
import { WorkingHoursService } from './working-hours.service';
import { AvailabilityService } from './availability.service';

/** One working-hours rule + one "is it open?" rule (AvailabilityService) for every flow. */
@Global()
@Module({
  providers: [WorkingHoursService, AvailabilityService],
  exports: [WorkingHoursService, AvailabilityService],
})
export class WorkingHoursModule {}
