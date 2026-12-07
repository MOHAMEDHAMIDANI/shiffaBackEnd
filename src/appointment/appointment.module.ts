import { BookMergeService } from './services/book-merge.service';
import { BranchClosingListener } from './listeners/branch-closing.listener';
import { BranchScheduleListener } from './listeners/branch-schedule.listener';
import { PatientResolverModule } from 'src/patient/patient-resolver.module';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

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
// Worker
import { RecurringGenerationWorker } from './workers/recurring-generation.worker';
import { RecurringAppointmentScheduler } from './schedulers/recurring-appointment.scheduler';
import { AppointmentReminderWorker } from './workers/appointment-reminder.worker';
import { AppointmentAvailabilityService } from './services/appointment-availability.service';
import { ClinicMemberModule } from 'src/clinic_member/clinic_member.module';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ScheduleResetWorker } from './workers/schedule-reset.worker';
import { ScheduleResetService } from './services/schedule-reset.service';
import { RecurringGenerationService } from './services/recurring-generation.service';
import { DoctorBranchAssociationModule } from 'src/doctor-branch-association/doctor-branch-association.module';

@Module({
  imports: [
    PatientResolverModule,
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

    forwardRef(() => RealtimeModule),
    forwardRef(() => DoctorAvailabilityModule),
    RedisModule,
    forwardRef(() => UserModule),
    JwtModule,
    forwardRef(() => DoctorModule),
    forwardRef(() => ClinicBranchModule),
    forwardRef(() => PatientModule),
    ClinicMemberModule,
    forwardRef(() => DoctorBranchAssociationModule),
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
    // Worker
    RecurringGenerationWorker,
    RecurringAppointmentScheduler,
    AppointmentReminderWorker,
    ScheduleResetService,
    BranchScheduleListener,
    BranchClosingListener,
    BookMergeService,
    RecurringGenerationService,
    ScheduleResetWorker,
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
    ScheduleResetService,
  ],
})
export class AppointmentModule {}
