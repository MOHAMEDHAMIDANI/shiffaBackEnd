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
import { VisitLetterEntity } from 'src/visit/entity/visit_letter.entity';
import { NoteEntity } from 'src/note/entity/note.entity';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { InpatientAdmissionEntity } from 'src/inpatient/entity/inpatient_admission.entity';
import { DocumentPermissionEntity } from 'src/document_permission/entity/document_permission.entity';
import { EmergencyAccessEntity } from 'src/document_permission/entity/emergency_access.entity';
import { RadiologyResultEntity } from 'src/orders/entity/radiology_result.entity';
import { LabResultEntity } from 'src/orders/entity/lab_result.entity';
import { RadiologyOrderDetailEntity } from 'src/orders/entity/radiology_order_detail.entity';
import { LabOrderDetailEntity } from 'src/orders/entity/lab_order_detail.entity';
import { PatientDocumentRequestEntity } from 'src/orders/entity/patient_document_request.entity';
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
      VisitLetterEntity,
      NoteEntity,
      PrescriptionEntity,
      AncillaryOrderEntity,
      InpatientAdmissionEntity,
      DocumentPermissionEntity,
      EmergencyAccessEntity,
      RadiologyResultEntity,
      LabResultEntity,
      RadiologyOrderDetailEntity,
      LabOrderDetailEntity,
      PatientDocumentRequestEntity,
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
