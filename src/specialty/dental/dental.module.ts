import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DentalController } from './dental.controller';
import { DentalService } from './dental.service';
import { ToothRecordEntity } from './entity/tooth-record.entity';
import { TreatmentPlanEntity } from './entity/treatment-plan.entity';
import { PerioChartEntity } from './entity/perio-chart.entity';
import { DentalScanEntity } from './entity/dental-scan.entity';
import { ImplantRegistryEntity } from './entity/implant-registry.entity';
import { EndoTreatmentEntity } from './entity/endo-treatment.entity';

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
    ]),
  ],
  controllers: [DentalController],
  providers: [DentalService],
  exports: [DentalService],
})
export class DentalModule {}
