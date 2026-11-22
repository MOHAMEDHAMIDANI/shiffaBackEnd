import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  DicomAgentController,
  ImagingFleetAdminController,
  ImagingGatewayController,
} from './dicom-agent.controller';
import { DicomAgentService } from './dicom-agent.service';
import { DicomInstallerService } from './dicom-installer.service';
import { DicomAgentCommandEntity } from './entity/dicom_agent_command.entity';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { RadiologyResultEntity } from 'src/orders/entity/radiology_result.entity';
import { RadiologyOrderDetailEntity } from 'src/orders/entity/radiology_order_detail.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { MedicalDocumentModule } from 'src/medical_document/medical_document.module';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { ImagingStudyModule } from 'src/imaging_study/imaging-study.module';

@Module({
  imports: [
    MedicalDocumentModule,
    ImagingStudyModule,
    TypeOrmModule.forFeature([
      AncillaryOrderEntity,
      RadiologyResultEntity,
      RadiologyOrderDetailEntity,
      ClinicEntity,
      MedicalDocumentEntity,
      DicomAgentCommandEntity,
    ]),
  ],
  controllers: [
    DicomAgentController,
    ImagingGatewayController,
    ImagingFleetAdminController,
  ],
  // PatientAccessService only needs DataSource; provided directly like other modules.
  providers: [DicomAgentService, DicomInstallerService, PatientAccessService],
  exports: [DicomAgentService],
})
export class DicomAgentModule {}
