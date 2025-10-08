import { Module } from '@nestjs/common';
import { PrescriptionHistoryController } from './prescription_history.controller';
import { PrescriptionHistoryService } from './prescription_history.service';

@Module({
  controllers: [PrescriptionHistoryController],
  providers: [PrescriptionHistoryService]
})
export class PrescriptionHistoryModule {}
