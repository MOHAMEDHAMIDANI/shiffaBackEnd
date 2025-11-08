import { Module } from '@nestjs/common';
import { DoctorAvailabilityController } from './doctor_availability.controller';
import { DoctorAvailabilityService } from './doctor_availability.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DoctorAvailabilityEntity } from './entity/doctor_availability.entity';
import { DoctorAvailabilityRepository } from './doctor_availability.repository';


@Module({
  imports: [TypeOrmModule.forFeature([DoctorAvailabilityEntity])],
  controllers: [DoctorAvailabilityController],
  providers: [DoctorAvailabilityService, DoctorAvailabilityRepository],
  exports: [DoctorAvailabilityService, DoctorAvailabilityRepository],
})
export class DoctorAvailabilityModule { }
