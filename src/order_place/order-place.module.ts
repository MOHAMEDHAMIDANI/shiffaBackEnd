import { Module } from '@nestjs/common';
import { OrdersModule } from 'src/orders/orders.module';
import { RadiologyBookingModule } from 'src/radiology_booking/radiology-booking.module';
import { WorkingHoursModule } from 'src/working_hours/working-hours.module';
import { OrderPlaceController } from './order-place.controller';
import { OrderPlaceService } from './order-place.service';

@Module({
  imports: [OrdersModule, RadiologyBookingModule, WorkingHoursModule],
  controllers: [OrderPlaceController],
  providers: [OrderPlaceService],
})
export class OrderPlaceModule {}
