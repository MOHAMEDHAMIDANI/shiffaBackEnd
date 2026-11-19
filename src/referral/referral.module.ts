import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { ReferralEntity } from './entity/referral.entity';
import { ReferralService } from './referral.service';
import { ReferralController } from './referral.controller';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { PatientDoctorEntity } from 'src/patient/entity/patient-doctor.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { VisitEntity } from 'src/visit/entity/visit.entity';
import { PatientModule } from 'src/patient/patient.module';
import { VisitModule } from 'src/visit/visit.module';
import { ChatSystemModule } from 'src/chat_message/chat_system.module';
import { DocumentPermissionModule } from 'src/document_permission/document_permission.module';

@Module({
  imports: [
    ConfigModule,
    JwtModule.register({}),
    TypeOrmModule.forFeature([
      ReferralEntity,
      DoctorEntity,
      PatientEntity,
      PatientDoctorEntity,
      MedicalDocumentEntity,
      VisitEntity,
    ]),
    forwardRef(() => PatientModule),
    forwardRef(() => VisitModule),
    ChatSystemModule,
    DocumentPermissionModule,
  ],
  controllers: [ReferralController],
  providers: [ReferralService],
  exports: [ReferralService],
})
export class ReferralModule {}
