import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { VisitEntity } from './entity/visit.entity';
import { VisitLetterEntity } from './entity/visit_letter.entity';
import { VisitService } from './visit.service';
import { VisitController } from './visit.controller';
import { VisitVerifyController } from './visit-verify.controller';
import { QrBarcodeService } from 'src/common/services/qr-barcode.service';
import { VisitLetterPdfService } from './services/visit-letter-pdf.service';
import { VisitReportPdfService } from './services/visit-report-pdf.service';

import { ConfigModule } from '@nestjs/config';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { NoteEntity } from 'src/note/entity/note.entity';
import { PrescriptionPrintConfigModule } from 'src/prescription_print_config/prescription_print_config.module';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { PatientModule } from 'src/patient/patient.module';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { PatientAccessGuard } from 'src/patient/patient-access.guard';
import { SigningModule } from 'src/common/signing/signing.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      VisitEntity,
      VisitLetterEntity,
      MedicalDocumentEntity,
      NoteEntity,
      PatientEntity,
    ]),
    JwtModule,
    ConfigModule,
    PrescriptionPrintConfigModule,
    forwardRef(() => PatientModule),
    SigningModule,
  ],
  controllers: [VisitController, VisitVerifyController],
  providers: [
    VisitService,
    QrBarcodeService,
    VisitLetterPdfService,
    VisitReportPdfService,
    PatientAccessService,
    PatientAccessGuard,
  ],
  exports: [VisitService, VisitLetterPdfService, VisitReportPdfService],
})
export class VisitModule {}
