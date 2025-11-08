import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppointmentController } from './appointment.controller';
import { AppointmentService } from './appointment.service';
import { AppointmentServiceEvents } from './appointment.service';
import { EventPublisher } from 'src/events/event.publisher';
import { RealtimeModule } from 'src/realtime/realtime.module';
import { AppointmentsGateway } from './appointments.gateway';
import { AppointmentEntity } from './entity/appointment.entity';
import { AppointmentRepository } from './appointment.repository';
import { AppointmentSlotEntity } from './entity/appointment_slot.entity';
import { AppointmentDayEntity } from './entity/appointment-day.entity';
import { RecurringAppointmentEntity } from './entity/recurring-appointment.entity';
import { RecurringPatternEntity } from './entity/recurring-pattern.entity';
import { DoctorAvailabilityEntity } from 'src/doctor_availability/entity/doctor_availability.entity';
import { DoctorAvailabilityModule } from 'src/doctor_availability/doctor_availability.module';

@Module({
  imports: [TypeOrmModule.forFeature([AppointmentEntity, AppointmentSlotEntity, AppointmentDayEntity, RecurringAppointmentEntity, RecurringPatternEntity, DoctorAvailabilityEntity]), forwardRef(() => RealtimeModule), forwardRef(() => DoctorAvailabilityModule)],
  controllers: [AppointmentController],
  providers: [
    AppointmentService,
    AppointmentRepository,
    AppointmentServiceEvents,
    EventPublisher,
    AppointmentsGateway
  ],
  exports: [AppointmentService, AppointmentRepository, AppointmentServiceEvents, AppointmentsGateway]
})
export class AppointmentModule { }
