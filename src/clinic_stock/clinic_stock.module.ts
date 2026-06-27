import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicStockController } from './clinic_stock.controller';
import { ClinicStockService } from './clinic_stock.service';
import { ClinicStockEntity } from './entity/clinic_stock.entity';
import { ClinicStockRepository } from './clinic_stock.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([ClinicStockEntity]),
    JwtModule.register({}),
  ],
  controllers: [ClinicStockController],
  providers: [ClinicStockService, ClinicStockRepository],
})
export class ClinicStockModule {}
