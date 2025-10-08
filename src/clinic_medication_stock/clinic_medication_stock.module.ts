import { Module } from '@nestjs/common';
import { ClinicMedicationStockController } from './clinic_medication_stock.controller';
import { ClinicMedicationStockService } from './clinic_medication_stock.service';
import { ClinicMedicationStockService } from './clinic_medication_stock.service';
import { ClinicMedicationStockController } from './clinic_medication_stock.controller';

@Module({
  controllers: [ClinicMedicationStockController],
  providers: [ClinicMedicationStockService]
})
export class ClinicMedicationStockModule {}
