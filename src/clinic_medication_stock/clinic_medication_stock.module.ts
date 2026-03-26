import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicMedicationStockController } from './clinic_medication_stock.controller';
import { ClinicMedicationStockService } from './clinic_medication_stock.service';
import { ClinicMedicationStockEntity } from './entity/clinic_medication_stock.entity';
import { ClinicMedicationStockRepository } from './clinic_medication_stock.repository';
import { ClinicOwnerModule } from 'src/clinic_owner/clinic_owner.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([ClinicMedicationStockEntity]),
    ClinicOwnerModule,
  ],
  controllers: [ClinicMedicationStockController],
  providers: [ClinicMedicationStockService, ClinicMedicationStockRepository],
  exports: [ClinicMedicationStockService, ClinicMedicationStockRepository],
})
export class ClinicMedicationStockModule {}
