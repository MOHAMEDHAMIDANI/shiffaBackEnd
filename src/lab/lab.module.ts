import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { LabResultEntity } from 'src/orders/entity/lab_result.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { OrdersModule } from 'src/orders/orders.module';
import { PatientResolverModule } from 'src/patient/patient-resolver.module';
import { SigningModule } from 'src/common/signing/signing.module';
import { PrescriptionPrintConfigModule } from 'src/prescription_print_config/prescription_print_config.module';
import { StorageModule } from 'src/storage/storage.module';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import { DoctorSignatureAssetsService } from 'src/doctor/doctor-signature-assets.service';
import { LabTestEntity } from './entity/lab-test.entity';
import { LabTestRangeEntity } from './entity/lab-test-range.entity';
import { LabPanelEntity } from './entity/lab-panel.entity';
import { LabCatalogItemEntity } from './entity/lab-catalog-item.entity';
import { LabOrderItemEntity } from './entity/lab-order-item.entity';
import { LabSpecimenEntity } from './entity/lab-specimen.entity';
import { LabResultValueEntity } from './entity/lab-result-value.entity';
import { LabReportEntity } from './entity/lab-report.entity';
import { LabCatalogService } from './lab-catalog.service';
import { LabOrderService } from './lab-order.service';
import { LabLabelPdfService } from './lab-label-pdf.service';
import { LabScopeService } from './lab-scope.service';
import { LabReportService } from './lab-report.service';
import { LabReportPdfService } from './lab-report-pdf.service';
import { LabController } from './lab.controller';
import { LabResultsController, LabVerifyController } from './lab-results.controller';
import { LabOpsController, LabInstrumentController } from './lab-ops.controller';
import { LabBillingService } from './lab-billing.service';
import { LabAnalyticsService } from './lab-analytics.service';
import { LabExtrasService } from './lab-extras.service';
import { BillingModule } from 'src/billing/billing.module';
import { RadiologyBookingModule } from 'src/radiology_booking/radiology-booking.module';
import { DicomAgentModule } from 'src/dicom_agent/dicom-agent.module';
import { BillingConventionEntity } from 'src/radiology_booking/entity/billing_convention.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      LabTestEntity,
      LabTestRangeEntity,
      LabPanelEntity,
      LabCatalogItemEntity,
      LabOrderItemEntity,
      LabSpecimenEntity,
      LabResultValueEntity,
      LabReportEntity,
      AncillaryOrderEntity,
      LabResultEntity,
      PatientEntity,
      DoctorEntity,
      BillingConventionEntity,
    ]),
    OrdersModule,
    PatientResolverModule,
    SigningModule,
    PrescriptionPrintConfigModule,
    StorageModule,
    ConfigModule,
    BillingModule,
    RadiologyBookingModule,
    DicomAgentModule,
  ],
  controllers: [LabController, LabResultsController, LabVerifyController, LabOpsController, LabInstrumentController],
  providers: [
    LabCatalogService,
    LabOrderService,
    LabLabelPdfService,
    LabScopeService,
    LabReportService,
    LabReportPdfService,
    QrBarcodeService,
    DoctorSignatureAssetsService,
    LabBillingService,
    LabAnalyticsService,
    LabExtrasService,
  ],
  exports: [LabCatalogService, LabOrderService, LabReportService],
})
export class LabModule {}
