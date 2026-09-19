import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicStockController } from './clinic_stock.controller';
import { ClinicStockService } from './clinic_stock.service';
import { ClinicStockEntity } from './entity/clinic_stock.entity';
import { ClinicStockMovementEntity } from './entity/clinic_stock_movement.entity';
import { ClinicStockAuditEntity } from './entity/clinic_stock_audit.entity';
import { ClinicStockRepository } from './clinic_stock.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ClinicStockEntity,
      ClinicStockMovementEntity,
      ClinicStockAuditEntity,
    ]),
    JwtModule.register({}),
  ],
  controllers: [ClinicStockController],
  providers: [ClinicStockService, ClinicStockRepository],
})
export class ClinicStockModule {}
