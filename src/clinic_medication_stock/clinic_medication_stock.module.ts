import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicMedicationStockController } from './clinic_medication_stock.controller';
import { ClinicMedicationStockService } from './clinic_medication_stock.service';
import { ClinicMedicationStockEntity } from './entity/clinic_medication_stock.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([ClinicMedicationStockEntity], 'globalDB'),
  ],
  controllers: [ClinicMedicationStockController],
  providers: [ClinicMedicationStockService],
})
export class ClinicMedicationStockModule {}
