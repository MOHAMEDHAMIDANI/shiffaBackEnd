import { Module, forwardRef } from '@nestjs/common';
import { MedicalDocumentModule } from 'src/medical_document/medical_document.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientResolverModule } from 'src/patient/patient-resolver.module';
import { BookletModule } from 'src/booklet/booklet.module';
import { SpecialtyEpisodeEntity, SpecialtyRecordEntity } from './entity/specialty-record.entity';
import { SpecialtyRecordService } from './specialty-record.service';
import { SpecialtyRecordController } from './specialty-record.controller';
import { SpecialtyRecordPdfService } from './specialty-record-pdf.service';
import { SpecialtyPresetService } from './specialty-preset.service';
import { SpecialtyPresetEntity } from './entity/specialty-preset.entity';
import { PrescriptionPrintConfigModule } from 'src/prescription_print_config/prescription_print_config.module';

@Module({
  imports: [TypeOrmModule.forFeature([SpecialtyRecordEntity, SpecialtyEpisodeEntity, SpecialtyPresetEntity]), PatientResolverModule, BookletModule, PrescriptionPrintConfigModule, forwardRef(() => MedicalDocumentModule)],
  controllers: [SpecialtyRecordController],
  providers: [SpecialtyRecordService, SpecialtyRecordPdfService, SpecialtyPresetService],
  exports: [SpecialtyRecordService],
})
export class SpecialtyRecordsModule {}
