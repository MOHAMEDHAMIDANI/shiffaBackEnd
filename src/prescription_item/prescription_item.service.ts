import { Injectable } from '@nestjs/common';
import { PrescriptionItemRepository } from './prescription_item.repository';
import { PrescriptionItemEntity } from './entity/prescription_item.entity';
import { CreatePrescriptionItemDto } from './dto/create-prescription_item.dto';
import { UpdatePrescriptionItemDto } from './dto/update-prescription_item.dto';

@Injectable()
export class PrescriptionItemService {
  constructor(private readonly repository: PrescriptionItemRepository) {}

  async createItems(
    prescriptionId: string,
    items: CreatePrescriptionItemDto[],
  ): Promise<PrescriptionItemEntity[]> {
    return this.repository.createMany(prescriptionId, items);
  }

  async addItem(
    prescriptionId: string,
    dto: CreatePrescriptionItemDto,
  ): Promise<PrescriptionItemEntity> {
    return this.repository.create(prescriptionId, dto);
  }

  async updateItem(
    id: string,
    dto: UpdatePrescriptionItemDto,
  ): Promise<PrescriptionItemEntity> {
    return this.repository.update(id, dto);
  }

  async removeItem(id: string): Promise<void> {
    return this.repository.remove(id);
  }

  async getItemsByPrescription(
    prescriptionId: string,
  ): Promise<PrescriptionItemEntity[]> {
    return this.repository.findByPrescription(prescriptionId);
  }
}
