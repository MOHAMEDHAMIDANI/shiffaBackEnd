import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { OrdersModule } from 'src/orders/orders.module';
import { PatientModule } from 'src/patient/patient.module';
import { ClinicQueueModule } from 'src/clinic_queue/clinic_queue.module';
import { LabModule } from 'src/lab/lab.module';
import { RadiologyBookingModule } from 'src/radiology_booking/radiology-booking.module';
import { LabHoursEntity } from './lab-hours.entity';
import { LabBookingService } from './lab-booking.service';
import { LabBookingController, LabDeskController } from './lab-booking.controller';

/** Lab booking like a radiology center: tests + a time → check-in → lab queue ticket. */
@Module({
  imports: [
    TypeOrmModule.forFeature([LabHoursEntity, AncillaryOrderEntity, PatientEntity]),
    OrdersModule,
    forwardRef(() => PatientModule),
    ClinicQueueModule,
    LabModule,
    RadiologyBookingModule,
  ],
  controllers: [LabDeskController, LabBookingController],
  providers: [LabBookingService],
})
export class LabBookingModule {}
