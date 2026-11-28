import { PatientResolverModule } from 'src/patient/patient-resolver.module';
import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RadiologyExamEntity } from './entity/radiology_exam.entity';
import { RadiologyExamScheduleEntity } from './entity/radiology_exam_schedule.entity';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { OrdersModule } from 'src/orders/orders.module';
import { PatientModule } from 'src/patient/patient.module';
import { ClinicQueueModule } from 'src/clinic_queue/clinic_queue.module';
import { RadiologyBookingService } from './radiology-booking.service';
import { RadiologyBillingService } from './radiology-billing.service';
import { RadiologyAnalyticsService } from './radiology-analytics.service';
import { BillingConventionEntity } from './entity/billing_convention.entity';
import { BillingModule } from 'src/billing/billing.module';
import { RadiologyBookingController, RadiologyDepartmentController } from './radiology-booking.controller';

/**
 * RIS department flow (booking owned by the department, check-in, room
 * queues). Separate from src/appointment: doctor booking is not involved.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([RadiologyExamEntity, RadiologyExamScheduleEntity, AncillaryOrderEntity, PatientEntity, BillingConventionEntity]),
    BillingModule,
    OrdersModule,
    forwardRef(() => PatientModule),
    PatientResolverModule,
    ClinicQueueModule,
  ],
  controllers: [RadiologyDepartmentController, RadiologyBookingController],
  providers: [RadiologyBookingService, RadiologyBillingService, RadiologyAnalyticsService],
  exports: [RadiologyBookingService, RadiologyBillingService],
})
export class RadiologyBookingModule {}
