import { Module } from '@nestjs/common';
import { DoctorAvailabilityController } from './doctor_availability.controller';
import { DoctorAvailabilityService } from './doctor_availability.service';

@Module({
  controllers: [DoctorAvailabilityController],
  providers: [DoctorAvailabilityService]
})
export class DoctorAvailabilityModule {}
