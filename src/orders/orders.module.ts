import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { OrdersService } from './orders.service';
import { ExamRedoService } from './exam-redo.service';
import { OrdersController } from './orders.controller';
import { AncillaryOrderEntity } from './entity/ancillary_order.entity';
import { RadiologyOrderDetailEntity } from './entity/radiology_order_detail.entity';
import { RadiologyResultEntity } from './entity/radiology_result.entity';
import { LabOrderDetailEntity } from './entity/lab_order_detail.entity';
import { LabResultEntity } from './entity/lab_result.entity';
import { PharmacyOrderDetailEntity } from './entity/pharmacy_order_detail.entity';
import { PatientDocumentRequestEntity } from './entity/patient_document_request.entity';
import { RadiologyResultShareEntity } from './entity/radiology_result_share.entity';
import { ReportTemplateEntity } from './entity/report_template.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { PatientModule } from 'src/patient/patient.module';

import { ReportTemplateService } from './report-template.service';
import { ReportTemplateController } from './report-template.controller';
import { ChatSystemModule } from 'src/chat_message/chat_system.module';
import { PrescriptionPrintConfigModule } from 'src/prescription_print_config/prescription_print_config.module';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import { AncillaryOrderPdfService } from './services/ancillary-order-pdf.service';
import { SigningModule } from 'src/common/signing/signing.module';
import { VisitEntity } from 'src/visit/entity/visit.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { StorageModule } from 'src/storage/storage.module';
import { DoctorSignatureAssetsService } from 'src/doctor/doctor-signature-assets.service';
import { RadiologyReportPdfService } from './services/radiology-report-pdf.service';
import { RadiologyVerifyController } from './radiology-verify.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      AncillaryOrderEntity,
      RadiologyOrderDetailEntity,
      RadiologyResultEntity,
      RadiologyResultShareEntity,
      ReportTemplateEntity,
      LabOrderDetailEntity,
      LabResultEntity,
      PharmacyOrderDetailEntity,
      PatientDocumentRequestEntity,
      PatientEntity,
      UserEntity,
      VisitEntity,
      DoctorEntity,
    ]),
    forwardRef(() => PatientModule),
    ChatSystemModule,
    PrescriptionPrintConfigModule,
    ConfigModule,
    SigningModule,
    StorageModule,
  ],
  providers: [
    OrdersService,
    ExamRedoService,
    ReportTemplateService,
    QrBarcodeService,
    AncillaryOrderPdfService,
    RadiologyReportPdfService,
    // Reads the signer's stamp/signature images (private storage) for the PDF.
    DoctorSignatureAssetsService,
  ],
  controllers: [OrdersController, ReportTemplateController, RadiologyVerifyController],
  exports: [OrdersService, ExamRedoService, AncillaryOrderPdfService],
})
export class OrdersModule {}
