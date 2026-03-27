import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PrescriptionItemController } from './prescription_item.controller';
import { PrescriptionItemService } from './prescription_item.service';
import { PrescriptionItemEntity } from './entity/prescription_item.entity';
import { PrescriptionItemRepository } from './prescription_item.repository';
import { MedicationCatalogModule } from '../medication_catalog/medication_catalog.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([PrescriptionItemEntity]),
    MedicationCatalogModule,
  ],
  controllers: [PrescriptionItemController],
  providers: [PrescriptionItemService, PrescriptionItemRepository],
  exports: [PrescriptionItemService],
})
export class PrescriptionItemModule {}
