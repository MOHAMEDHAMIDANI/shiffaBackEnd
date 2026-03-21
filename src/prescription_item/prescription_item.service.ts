import { Injectable } from '@nestjs/common';
import { PrescriptionItemRepository } from './prescription_item.repository';
import { PrescriptionItemEntity } from './entity/prescription_item.entity';
import { CreatePrescriptionItemDto } from './dto/create-prescription_item.dto';
import { UpdatePrescriptionItemDto } from './dto/update-prescription_item.dto';
import { MedicationCatalogService } from '../medication_catalog/medication_catalog.service';

@Injectable()
export class PrescriptionItemService {
  constructor(
    private readonly repository: PrescriptionItemRepository,
    private readonly medicationCatalogService: MedicationCatalogService,
  ) {}

  async createItems(
    prescriptionId: string,
    items: CreatePrescriptionItemDto[],
  ): Promise<PrescriptionItemEntity[]> {
    const enrichedItems = await Promise.all(
      items.map(async (item) => this.enrichItem(item)),
    );
    return this.repository.createMany(prescriptionId, enrichedItems);
  }

  async addItem(
    prescriptionId: string,
    dto: CreatePrescriptionItemDto,
  ): Promise<PrescriptionItemEntity> {
    const enriched = await this.enrichItem(dto);
    return this.repository.create(prescriptionId, enriched);
  }

  private async enrichItem(
    dto: CreatePrescriptionItemDto,
  ): Promise<CreatePrescriptionItemDto> {
    if (!dto.medicationId) return dto;

    try {
      const med = await this.medicationCatalogService.findOne(dto.medicationId);
      return {
        ...dto,
        medicationName: med.nom_de_marque || dto.medicationName,
        dci: med.dci,
        medicationForm: med.forme,
      };
    } catch (e) {
      // If medication not found in catalog, return original DTO
      return dto;
    }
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
