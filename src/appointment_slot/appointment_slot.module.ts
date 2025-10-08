import { Module } from '@nestjs/common';
import { AppointmentSlotController } from './appointment_slot.controller';
import { AppointmentSlotService } from './appointment_slot.service';

@Module({
  controllers: [AppointmentSlotController],
  providers: [AppointmentSlotService]
})
export class AppointmentSlotModule {}
