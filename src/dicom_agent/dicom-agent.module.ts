import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DicomAgentController,
  RadiologyCenterAdminController,
} from './dicom-agent.controller';
import { DicomAgentService } from './dicom-agent.service';
import { DicomInstallerService } from './dicom-installer.service';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { RadiologyResultEntity } from 'src/orders/entity/radiology_result.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { MedicalDocumentModule } from 'src/medical_document/medical_document.module';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';

@Module({
  imports: [
    MedicalDocumentModule,
    TypeOrmModule.forFeature([
      AncillaryOrderEntity,
      RadiologyResultEntity,
      ClinicEntity,
      MedicalDocumentEntity,
    ]),
  ],
  controllers: [DicomAgentController, RadiologyCenterAdminController],
  providers: [DicomAgentService, DicomInstallerService],
  exports: [DicomAgentService],
})
export class DicomAgentModule {}
