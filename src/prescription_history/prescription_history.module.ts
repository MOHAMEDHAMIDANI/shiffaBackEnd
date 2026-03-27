import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PrescriptionHistoryController } from './prescription_history.controller';
import { PrescriptionHistoryService } from './prescription_history.service';
import { PrescriptionHistoryEntity } from './entity/prescription_history.entity';
import { PrescriptionHistoryRepository } from './prescription_history.repository';

@Module({
  imports: [TypeOrmModule.forFeature([PrescriptionHistoryEntity])],
  controllers: [PrescriptionHistoryController],
  providers: [PrescriptionHistoryService, PrescriptionHistoryRepository],
  exports: [PrescriptionHistoryService],
})
export class PrescriptionHistoryModule {}
