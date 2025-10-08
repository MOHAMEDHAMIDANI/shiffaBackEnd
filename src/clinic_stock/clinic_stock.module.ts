import { Module } from '@nestjs/common';
import { ClinicStockController } from './clinic_stock.controller';
import { ClinicStockService } from './clinic_stock.service';

@Module({
  controllers: [ClinicStockController],
  providers: [ClinicStockService]
})
export class ClinicStockModule {}
