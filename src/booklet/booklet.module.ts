import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { VitalsLogEntity } from 'src/vitals/entity/vitals_log.entity';
import { MedicalRecordEntity } from 'src/medical_record/entity/medical_record.entity';
import { PatientResolverModule } from 'src/patient/patient-resolver.module';
import { MedicalDocumentModule } from 'src/medical_document/medical_document.module';
import {
  GrowthMeasurementEntity,
  PatientConditionEntity,
  PatientImmunizationEntity,
  PatientScreeningEntity,
  PregnancyEntity,
  ScreeningRuleEntity,
  VaccineEntity,
  VaccineScheduleDoseEntity,
  WhoGrowthLmsEntity,
} from './booklet.entity';
import { BookletService } from './booklet.service';
import { BookletPdfService } from './booklet-pdf.service';
import { BookletController, PublicBookletController } from './booklet.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      VaccineEntity,
      VaccineScheduleDoseEntity,
      PatientImmunizationEntity,
      GrowthMeasurementEntity,
      PatientConditionEntity,
      ScreeningRuleEntity,
      PatientScreeningEntity,
      PregnancyEntity,
      WhoGrowthLmsEntity,
      PatientEntity,
      VitalsLogEntity,
      MedicalRecordEntity,
    ]),
    PatientResolverModule,
    MedicalDocumentModule,
  ],
  controllers: [BookletController, PublicBookletController],
  providers: [BookletService, BookletPdfService],
  exports: [BookletService],
})
export class BookletModule {}
