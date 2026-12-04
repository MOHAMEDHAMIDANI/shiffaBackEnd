import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicStockController } from './clinic_stock.controller';
import { ClinicStockService } from './clinic_stock.service';
import { ClinicStockEntity } from './entity/clinic_stock.entity';
import { ClinicStockMovementEntity } from './entity/clinic_stock_movement.entity';
import { ClinicStockAuditEntity } from './entity/clinic_stock_audit.entity';
import { ClinicStockRepository } from './clinic_stock.repository';
import { StockLocationEntity } from './entity/stock_location.entity';
import { StockOpsService } from './stock-ops.service';
import { StockOpsController } from './stock-ops.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ClinicStockEntity,
      ClinicStockMovementEntity,
      ClinicStockAuditEntity,
      StockLocationEntity,
    ]),
    JwtModule.register({}),
  ],
  controllers: [ClinicStockController, StockOpsController],
  providers: [ClinicStockService, ClinicStockRepository, StockOpsService],
})
export class ClinicStockModule {}
