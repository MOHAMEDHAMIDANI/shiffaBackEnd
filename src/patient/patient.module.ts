import { Module, forwardRef } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { PatientController } from './patient.controller';
import { PatientService } from './patient.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientEntity } from './entity/patient.entity';
import { PatientClinicEntity } from './entity/patient-clinic.entity';
import { patientRepository } from './patient.repository';
import { UserModule } from 'src/user/user.module';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { MedicalDocumentRepository } from 'src/medical_document/medical_document.repository';
import { MedicalRecordEntity } from 'src/medical_record/entity/medical_record.entity';
import { MedicalRecordRepository } from 'src/medical_record/medical_record.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([PatientEntity, PatientClinicEntity, MedicalDocumentEntity, MedicalRecordEntity]),
    JwtModule.register({}),
    ConfigModule,
    forwardRef(() => UserModule),
  ],
  controllers: [PatientController],
  providers: [PatientService, patientRepository, MedicalDocumentRepository, MedicalRecordRepository],
  exports: [PatientService, patientRepository, TypeOrmModule],
})
export class PatientModule {}
