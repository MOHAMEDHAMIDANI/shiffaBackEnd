import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ServiceRequestEntity } from './entity/service_request.entity';
import { ServiceRequestOccurrenceEntity } from './entity/service_request_occurrence.entity';
import { MedicationScheduleEntity } from './entity/medication_schedule.entity';
import { DoseHistoryEntity } from './entity/dose_history.entity';
import { ServiceRequestService } from './service_request.service';
import { ServiceRequestController } from './service_request.controller';
import { ServiceRequestWorker } from './workers/service-request.worker';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ServiceRequestEntity,
      ServiceRequestOccurrenceEntity,
      MedicationScheduleEntity,
      DoseHistoryEntity,
    ]),
  ],
  controllers: [ServiceRequestController],
  providers: [ServiceRequestService, ServiceRequestWorker],
  exports: [ServiceRequestService],
})
export class ServiceRequestModule {}

