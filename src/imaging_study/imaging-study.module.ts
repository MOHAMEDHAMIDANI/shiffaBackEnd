import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ImagingStudyEntity } from './entity/imaging_study.entity';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { RadiologyResultEntity } from 'src/orders/entity/radiology_result.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { OrdersModule } from 'src/orders/orders.module';
import { ImagingStudyService } from './imaging-study.service';
import { ImagingStudyController } from './imaging-study.controller';

/** Patient imaging: studies from scanners, uploads and clinic devices. */
@Module({
  imports: [
    TypeOrmModule.forFeature([ImagingStudyEntity, AncillaryOrderEntity, RadiologyResultEntity, MedicalDocumentEntity, PatientEntity]),
    OrdersModule,
  ],
  controllers: [ImagingStudyController],
  // PatientAccessService only needs DataSource; provided directly like other modules.
  providers: [ImagingStudyService, PatientAccessService],
  exports: [ImagingStudyService],
})
export class ImagingStudyModule {}
