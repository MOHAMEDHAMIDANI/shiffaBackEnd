import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MedicationCatalogEntity } from './entity/medication_catalog.entity';
import { CreateMedicationCatalogDto } from './dto/create-medication_catalog.dto';
import { UpdateMedicationCatalogDto } from './dto/update-medication_catalog.dto';

@Injectable()
export class MedicationCatalogRepository {
  constructor(
    @InjectRepository(MedicationCatalogEntity, 'globalDB')
    private readonly repository: Repository<MedicationCatalogEntity>,
  ) {}

  async create(
    dto: CreateMedicationCatalogDto,
  ): Promise<MedicationCatalogEntity> {
    const entity = this.repository.create(dto as any);
    return this.repository.save(entity as any);
  }

  async findAll(): Promise<MedicationCatalogEntity[]> {
    return this.repository.find({ order: { createdAt: 'DESC' } });
  }

  async findOne(id: string): Promise<MedicationCatalogEntity> {
    const found = await this.repository.findOne({ where: { id } });
    if (!found)
      throw new NotFoundException('Medication catalog entry not found');
    return found;
  }

  async update(
    id: string,
    dto: UpdateMedicationCatalogDto,
  ): Promise<MedicationCatalogEntity> {
    const existing = await this.findOne(id);
    Object.assign(existing, dto);
    return this.repository.save(existing);
  }

  async remove(id: string): Promise<void> {
    const res = await this.repository.delete(id);
    if (!res.affected)
      throw new NotFoundException('Medication catalog entry not found');
  }
}
