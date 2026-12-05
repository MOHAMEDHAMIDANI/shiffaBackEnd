import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DentalController } from './dental.controller';
import { DentalService } from './dental.service';
import { ToothRecordEntity } from './entity/tooth-record.entity';
import { TreatmentPlanEntity } from './entity/treatment-plan.entity';
import { PerioChartEntity } from './entity/perio-chart.entity';
import { DentalScanEntity } from './entity/dental-scan.entity';
import { ImplantRegistryEntity } from './entity/implant-registry.entity';
import { EndoTreatmentEntity } from './entity/endo-treatment.entity';
import { PatientEntity } from '../../patient/entity/patient.entity';
import { PatientModule } from '../../patient/patient.module';
import { SpecialtyRecordsModule } from '../records/specialty-records.module';
import { BillingModule } from '../../billing/billing.module';
import { PrescriptionPrintConfigModule } from '../../prescription_print_config/prescription_print_config.module';
import { DentalDevisPdfService } from './dental-devis-pdf.service';
import { DentalPerioPdfService } from './dental-perio-pdf.service';

/**
 * Dental specialty module.
 *
 * Registers all dental entities with TypeORM and wires up
 * the controller + service. Imported by SpecialtyModule.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ToothRecordEntity,
      TreatmentPlanEntity,
      PerioChartEntity,
      DentalScanEntity,
      ImplantRegistryEntity,
      EndoTreatmentEntity,
      PatientEntity,
    ]),
    forwardRef(() => PatientModule),
    SpecialtyRecordsModule,
    forwardRef(() => BillingModule),
    PrescriptionPrintConfigModule,
  ],
  controllers: [DentalController],
  providers: [DentalService, DentalDevisPdfService, DentalPerioPdfService],
  exports: [DentalService],
})
export class DentalModule {}
