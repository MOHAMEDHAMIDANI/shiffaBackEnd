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

@Module({
  imports: [TypeOrmModule.forFeature([AppointmentEntity]), forwardRef(() => RealtimeModule)],
  controllers: [AppointmentController],
  providers: [AppointmentService, AppointmentRepository, AppointmentServiceEvents, EventPublisher, AppointmentsGateway],
  exports: [AppointmentService, AppointmentRepository, AppointmentServiceEvents, AppointmentsGateway]
})
export class AppointmentModule {}
