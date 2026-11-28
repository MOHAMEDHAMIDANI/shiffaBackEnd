import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppointmentModule } from 'src/appointment/appointment.module';
import { ClinicQueueModule } from 'src/clinic_queue/clinic_queue.module';
import { FacilityClosureEntity } from './entity/facility_closure.entity';
import { FacilityClosureService } from './facility-closure.service';
import { FacilityClosureController } from './facility-closure.controller';
import { ClosureImpactService } from './closure-impact.service';

/** Date closures of facilities + what they (and approved doctor leave) cancel. */
@Module({
  imports: [
    TypeOrmModule.forFeature([FacilityClosureEntity]),
    forwardRef(() => AppointmentModule),
    forwardRef(() => ClinicQueueModule),
  ],
  controllers: [FacilityClosureController],
  providers: [FacilityClosureService, ClosureImpactService],
  exports: [FacilityClosureService, ClosureImpactService],
})
export class FacilityClosureModule {}
