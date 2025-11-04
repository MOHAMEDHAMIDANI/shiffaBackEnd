import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MedicationCatalogController } from './medication_catalog.controller';
import { MedicationCatalogService } from './medication_catalog.service';
import { MedicationCatalogEntity } from './entity/medication_catalog.entity';
import { MedicationCatalogRepository } from './medication_catalog.repository';

@Module({
  imports: [TypeOrmModule.forFeature([MedicationCatalogEntity], 'globalDB')],
  controllers: [MedicationCatalogController],
  providers: [MedicationCatalogService, MedicationCatalogRepository],
})
export class MedicationCatalogModule {}
