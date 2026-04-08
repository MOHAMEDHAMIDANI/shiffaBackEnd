import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { ScheduleModule } from '@nestjs/schedule';
import { ConfigModule } from '@nestjs/config';
import { AppointmentController } from './appointment.controller';
import { AppointmentService } from './appointment.service';
import { AppointmentServiceEvents } from './appointment.service';
import { EventPublisher } from 'src/events/event.publisher';
import { RealtimeModule } from 'src/realtime/realtime.module';
import { RealtimeBroker } from 'src/realtime/realtime.broker';
import { RedisModule } from 'src/redis/redis.module';
import { AppointmentsGateway } from './appointments.gateway';
import { AppointmentEntity } from './entity/appointment.entity';
import { AppointmentRepository } from './repositories/appointment.repository';
import { AppointmentSlotEntity } from './entity/appointment_slot.entity';
import { AppointmentDayEntity } from './entity/appointment-day.entity';
import { RecurringAppointmentEntity } from './entity/recurring-appointment.entity';
import { RecurringPatternEntity } from './entity/recurring-pattern.entity';
import { DoctorAvailabilityEntity } from 'src/doctor_availability/entity/doctor_availability.entity';
import { DoctorAvailabilityModule } from 'src/doctor_availability/doctor_availability.module';
import { RecurringAppointmentRepository } from './repositories/recurringAppointment.repository';
import { AppointmentDayRepository } from './repositories/appointmentDay.repository';
import { AppointmentSlotRepository } from './repositories/appointmentSlot.repository';
import { UserModule } from 'src/user/user.module';
import { UserEntity } from 'src/user/entity/user.entity';
import { JwtModule } from '@nestjs/jwt';
import { CalenderService } from './calender.service';
import { DoctorModule } from 'src/doctor/doctor.module';
import { PatientModule } from 'src/patient/patient.module';
import { ClinicBranchModule } from 'src/clinic_branch/clinic_branch.module';
import { RecurringGenerationProcessor } from './processors/recurring-generation.processor';
import { RecurringAppointmentScheduler } from './schedulers/recurring-appointment.scheduler';
import { AppointmentReminderScheduler } from './schedulers/appointment-reminder.scheduler';
import { AppointmentAvailabilityService } from './services/appointment-availability.service';
import { ClinicMemberModule } from 'src/clinic_member/clinic_member.module';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';

@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forFeature([
      AppointmentEntity,
      AppointmentSlotEntity,
      AppointmentDayEntity,
      UserEntity,
      DoctorEntity,
      RecurringAppointmentEntity,
      RecurringPatternEntity,
      DoctorAvailabilityEntity,
    ]),
    BullModule.registerQueue({ name: 'appointment-generation' }),
    ScheduleModule.forRoot(),
    forwardRef(() => RealtimeModule),
    forwardRef(() => DoctorAvailabilityModule),
    RedisModule,
    forwardRef(() => UserModule),
    JwtModule,
    forwardRef(() => DoctorModule),
    forwardRef(() => ClinicBranchModule),
    forwardRef(() => PatientModule),
    ClinicMemberModule,
  ],
  controllers: [AppointmentController],
  providers: [
    CalenderService,
    AppointmentService,
    AppointmentAvailabilityService,
    AppointmentRepository,
    AppointmentServiceEvents,
    EventPublisher,
    AppointmentsGateway,
    RealtimeBroker,
    RecurringAppointmentRepository,
    AppointmentDayRepository,
    AppointmentSlotRepository,
    RecurringGenerationProcessor,
    RecurringAppointmentScheduler,
    AppointmentReminderScheduler,
  ],
  exports: [
    AppointmentService,
    AppointmentAvailabilityService,
    AppointmentRepository,
    AppointmentServiceEvents,
    AppointmentsGateway,
    RecurringAppointmentRepository,
    AppointmentDayRepository,
    AppointmentSlotRepository,
  ],
})
export class AppointmentModule {}
