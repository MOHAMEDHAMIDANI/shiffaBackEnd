import { Module } from '@nestjs/common';
import { MedicationCatalogController } from './medication_catalog.controller';
import { MedicationCatalogService } from './medication_catalog.service';

@Module({
  controllers: [MedicationCatalogController],
  providers: [MedicationCatalogService]
})
export class MedicationCatalogModule {}
