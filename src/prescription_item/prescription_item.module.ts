import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PrescriptionItemController } from './prescription_item.controller';
import { PrescriptionItemService } from './prescription_item.service';
import { PrescriptionItemEntity } from './entity/prescription_item.entity';
import { PrescriptionItemRepository } from './prescription_item.repository';

@Module({
  imports: [TypeOrmModule.forFeature([PrescriptionItemEntity])],
  controllers: [PrescriptionItemController],
  providers: [PrescriptionItemService, PrescriptionItemRepository],
  exports: [PrescriptionItemService],
})
export class PrescriptionItemModule {}
