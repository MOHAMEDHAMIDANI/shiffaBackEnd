import { Injectable } from '@nestjs/common';
import { MedicationCatalogEntity } from './entity/medication_catalog.entity';
import { ClinicMedicationEntity } from './entity/clinic_medication.entity';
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

  async createPrivate(
    clinicId: string,
    createdBy: string,
    dto: any,
  ): Promise<ClinicMedicationEntity> {
    return this.repository.createPrivate(clinicId, createdBy, dto);
  }

  async findAllPrivate(clinicId: string): Promise<ClinicMedicationEntity[]> {
    return this.repository.findAllPrivate(clinicId);
  }

  async updatePrivate(
    id: string,
    clinicId: string,
    dto: any,
  ): Promise<ClinicMedicationEntity> {
    return this.repository.updatePrivate(id, clinicId, dto);
  }

  async removePrivate(id: string, clinicId: string): Promise<void> {
    return this.repository.removePrivate(id, clinicId);
  }

  async findAll(): Promise<MedicationCatalogEntity[]> {
    return this.repository.findAll();
  }

  async search(
    query: string,
    limit?: number,
    clinicId?: string,
  ): Promise<any[]> {
    return this.repository.search(query, limit, clinicId);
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
