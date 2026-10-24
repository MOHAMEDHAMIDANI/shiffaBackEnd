import { Module, forwardRef } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { PatientController } from './patient.controller';
import { PatientService } from './patient.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientEntity } from './entity/patient.entity';
import { PatientClinicEntity } from './entity/patient-clinic.entity';
import { patientRepository } from './patient.repository';
import { PatientClinicRepository } from './patient-clinic.repository';
import { PatientClinicController } from './patient-clinic.controller';
import { UserModule } from 'src/user/user.module';
import { ClinicModule } from 'src/clinic/clinic.module';
import { NotificationModule } from 'src/notification/notification.module';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { MedicalDocumentRepository } from 'src/medical_document/medical_document.repository';
import { MedicalRecordEntity } from 'src/medical_record/entity/medical_record.entity';
import { MedicalRecordRepository } from 'src/medical_record/medical_record.repository';
import { ClinicBranchModule } from 'src/clinic_branch/clinic_branch.module';
import { PatientDoctorEntity } from './entity/patient-doctor.entity';
import { VisitEntity } from 'src/visit/entity/visit.entity';
import { NoteEntity } from 'src/note/entity/note.entity';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { PatientsGateway } from './patients.gateway';
import { PatientAccessService } from './patient-access.service';
import { PatientAccessGuard } from './patient-access.guard';
import { ClinicAccessGuard } from './clinic-access.guard';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PatientEntity,
      PatientClinicEntity,
      PatientDoctorEntity,
      MedicalDocumentEntity,
      MedicalRecordEntity,
      ClinicEntity,
      VisitEntity,
      NoteEntity,
      PrescriptionEntity,
    ]),
    JwtModule.register({}),
    ConfigModule,
    forwardRef(() => UserModule),
    forwardRef(() => ClinicModule),
    ClinicBranchModule,
    NotificationModule,
  ],
  controllers: [PatientController, PatientClinicController],
  providers: [
    PatientService,
    patientRepository,
    MedicalDocumentRepository,
    MedicalRecordRepository,
    PatientClinicRepository,
    PatientsGateway,
    PatientAccessService,
    PatientAccessGuard,
    ClinicAccessGuard,
  ],
  exports: [PatientService, patientRepository, TypeOrmModule, PatientsGateway, PatientAccessService, PatientAccessGuard, ClinicAccessGuard],
})
export class PatientModule {}
