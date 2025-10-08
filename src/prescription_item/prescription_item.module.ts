import { Module } from '@nestjs/common';
import { PrescriptionItemController } from './prescription_item.controller';
import { PrescriptionItemService } from './prescription_item.service';

@Module({
  controllers: [PrescriptionItemController],
  providers: [PrescriptionItemService]
})
export class PrescriptionItemModule {}
