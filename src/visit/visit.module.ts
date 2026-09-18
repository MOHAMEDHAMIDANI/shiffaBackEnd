import { Module } from '@nestjs/common';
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

@Module({
  imports: [
    TypeOrmModule.forFeature([
      VisitEntity,
      VisitLetterEntity,
      MedicalDocumentEntity,
      NoteEntity,
    ]),
    JwtModule,
    ConfigModule,
    PrescriptionPrintConfigModule,
  ],
  controllers: [VisitController, VisitVerifyController],
  providers: [
    VisitService,
    QrBarcodeService,
    VisitLetterPdfService,
    VisitReportPdfService,
  ],
  exports: [
    VisitService,
    VisitLetterPdfService,
    VisitReportPdfService,
  ],
})
export class VisitModule {}

