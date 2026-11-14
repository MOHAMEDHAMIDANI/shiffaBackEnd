import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { MulterModule } from '@nestjs/platform-express';
import { DocumentPermissionModule } from 'src/document_permission/document_permission.module';
import { UserModule } from 'src/user/user.module';
import { DoctorModule } from 'src/doctor/doctor.module';
import { MedicalDocumentController } from './medical_document.controller';
import { MedicalDocumentService } from './medical_document.service';
import { MedicalDocumentRepository } from './medical_document.repository';
import { MedicalDocumentEntity } from './entity/medical_document.entity';
import { PatientModule } from 'src/patient/patient.module';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { PatientAccessGuard } from 'src/patient/patient-access.guard';

@Module({
  imports: [
    TypeOrmModule.forFeature([MedicalDocumentEntity]),
    DocumentPermissionModule,
    UserModule,
    DoctorModule,
    JwtModule.register({}),
    ConfigModule,
    MulterModule.register({
      limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
    }),
    forwardRef(() => PatientModule),
  ],
  controllers: [MedicalDocumentController],
  providers: [MedicalDocumentService, MedicalDocumentRepository, PatientAccessService, PatientAccessGuard],
  exports: [MedicalDocumentService, MedicalDocumentRepository],
})
export class MedicalDocumentModule {}
