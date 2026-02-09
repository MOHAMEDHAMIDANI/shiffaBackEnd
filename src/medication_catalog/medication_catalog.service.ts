import { Injectable } from '@nestjs/common';
import { MedicationCatalogEntity } from './entity/medication_catalog.entity';
import { CreateMedicationCatalogDto } from './dto/create-medication_catalog.dto';
import { UpdateMedicationCatalogDto } from './dto/update-medication_catalog.dto';
import { MedicationCatalogRepository } from './medication_catalog.repository';

@Injectable()
export class MedicationCatalogService {
  constructor(private readonly repository: MedicationCatalogRepository) {}

  async create(
    dto: CreateMedicationCatalogDto,
  ): Promise<MedicationCatalogEntity> {
    return this.repository.create(dto);
  }

  async findAll(): Promise<MedicationCatalogEntity[]> {
    return this.repository.findAll();
  }

  async search(
    query: string,
    limit?: number,
  ): Promise<MedicationCatalogEntity[]> {
    return this.repository.search(query, limit);
  }

  async findByTherapeuticClass(
    therapeuticClass: string,
  ): Promise<MedicationCatalogEntity[]> {
    return this.repository.findByTherapeuticClass(therapeuticClass);
  }

  async findOne(id: string): Promise<MedicationCatalogEntity> {
    return this.repository.findOne(id);
  }

  async update(
    id: string,
    dto: UpdateMedicationCatalogDto,
  ): Promise<MedicationCatalogEntity> {
    return this.repository.update(id, dto);
  }

  async remove(id: string): Promise<void> {
    return this.repository.remove(id);
  }
}
