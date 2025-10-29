import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicStockController } from './clinic_stock.controller';
import { ClinicStockService } from './clinic_stock.service';
import { ClinicStockEntity } from './entity/clinic_stock.entity';

@Module({
  imports: [TypeOrmModule.forFeature([ClinicStockEntity], 'globalDB')],
  controllers: [ClinicStockController],
  providers: [ClinicStockService],
})
export class ClinicStockModule {}
