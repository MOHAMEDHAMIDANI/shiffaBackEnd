import { MedicalCatalogModule } from 'src/medical_catalog/medical_catalog.module';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MedicationCatalogController } from './medication_catalog.controller';
import { MedicationCatalogService } from './medication_catalog.service';
import { MedicationCatalogEntity } from './entity/medication_catalog.entity';
import { ClinicMedicationEntity } from './entity/clinic_medication.entity';
import { MedicationCatalogRepository } from './medication_catalog.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([MedicationCatalogEntity, ClinicMedicationEntity]),
    JwtModule.register({}),
    MedicalCatalogModule,
  ],
  controllers: [MedicationCatalogController],
  providers: [MedicationCatalogService, MedicationCatalogRepository],
  exports: [MedicationCatalogService],
})
export class MedicationCatalogModule {}
