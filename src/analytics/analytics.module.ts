import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { PatientAccessService } from 'src/patient/patient-access.service';

// Entities for direct TypeORM injection
import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { AppointmentDayEntity } from 'src/appointment/entity/appointment-day.entity';
import { AppointmentSlotEntity } from 'src/appointment/entity/appointment_slot.entity';
import { MedicalRecordEntity } from 'src/medical_record/entity/medical_record.entity';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { ClinicMedicationStockEntity } from 'src/clinic_medication_stock/entity/clinic_medication_stock.entity';
import { ClinicJoinRequestEntity } from 'src/clinic_join_request/entity/clinic_join_request.entity';
import { ClinicMemberEntity } from 'src/clinic_member/entity/clinic_member.entity';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { InvoiceEntity } from 'src/billing/entity/invoice.entity';

// Modules that export repositories we need
import { DoctorModule } from 'src/doctor/doctor.module';
import { PatientModule } from 'src/patient/patient.module';
import { ClinicOwnerModule } from 'src/clinic_owner/clinic_owner.module';
import { UserModule } from 'src/user/user.module';
import { ClinicQueueModule } from 'src/clinic_queue/clinic_queue.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AppointmentEntity,
      AppointmentDayEntity,
      AppointmentSlotEntity,
      MedicalRecordEntity,
      PrescriptionEntity,
      ClinicMedicationStockEntity,
      ClinicJoinRequestEntity,
      ClinicMemberEntity,
      DoctorBranchAssociationEntity,
      InvoiceEntity,
    ]),
    JwtModule,
    forwardRef(() => DoctorModule),
    forwardRef(() => PatientModule),
    forwardRef(() => ClinicOwnerModule),
    forwardRef(() => UserModule),
    forwardRef(() => ClinicQueueModule),
  ],
  controllers: [AnalyticsController],
  // PatientAccessService only needs DataSource; provided directly like other modules.
  providers: [AnalyticsService, PatientAccessService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
