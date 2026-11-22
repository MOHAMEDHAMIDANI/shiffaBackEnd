import { PatientResolverModule } from 'src/patient/patient-resolver.module';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { QueueSessionEntity } from './entity/queue_session.entity';
import { QueueTicketEntity } from './entity/queue_ticket.entity';
import { QueuePriorityCategoryEntity } from './entity/queue_priority_category.entity';
import { BranchQueueEntity } from './entity/branch_queue.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { DoctorAvailabilityEntity } from 'src/doctor_availability/entity/doctor_availability.entity';
import { DoctorQueueScheduleEntity } from './entity/doctor_queue_schedule.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { PrescriptionModule } from 'src/prescription/prescription.module';
import { VisitModule } from 'src/visit/visit.module';
import { ClinicQueueController } from './clinic_queue.controller';
import { ServiceQueueController } from './service-queue.controller';
import { ServiceQueueService } from './service-queue.service';
import { ClinicQueueService } from './clinic_queue.service';
import { QueueHoursService } from './queue-hours.service';
import { QueuePriorityService } from './queue_priority.service';
import { QueueAnalyticsService } from './queue_analytics.service';
import { QueueRepository } from './clinic_queue.repository';
import { QueueGateway } from './queue.gateway';
import { QueueScheduler } from './queue.scheduler';
import { QueueWorker } from './workers/queue.worker';
import { SmsService } from './sms.service';
import { EventPublisher } from 'src/events/event.publisher';
import { RealtimeModule } from 'src/realtime/realtime.module';

@Module({
  imports: [
    ConfigModule,
    JwtModule.register({}),
    TypeOrmModule.forFeature([
      QueueSessionEntity,
      QueueTicketEntity,
      QueuePriorityCategoryEntity,
      BranchQueueEntity,
      ClinicBranchEntity,
      DoctorAvailabilityEntity,
      DoctorQueueScheduleEntity,
      UserEntity,
      PatientEntity,
    ]),

    forwardRef(() => RealtimeModule),
    forwardRef(() => PrescriptionModule),
    forwardRef(() => VisitModule),
    PatientResolverModule,
  ],
  controllers: [ClinicQueueController, ServiceQueueController],
  providers: [
    ClinicQueueService,
    ServiceQueueService,
    QueueHoursService,
    QueuePriorityService,
    QueueAnalyticsService,
    QueueRepository,
    QueueGateway,
    QueueScheduler,
    QueueWorker,
    SmsService,
    EventPublisher,
  ],
  exports: [ClinicQueueService, QueueGateway, QueueRepository],
})
export class ClinicQueueModule {}
