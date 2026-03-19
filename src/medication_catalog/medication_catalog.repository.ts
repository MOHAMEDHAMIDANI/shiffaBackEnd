import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MedicationCatalogEntity } from './entity/medication_catalog.entity';
import { CreateMedicationCatalogDto } from './dto/create-medication_catalog.dto';
import { UpdateMedicationCatalogDto } from './dto/update-medication_catalog.dto';

@Injectable()
export class MedicationCatalogRepository {
  constructor(
    @InjectRepository(MedicationCatalogEntity, 'medicationDB')
    private readonly repository: Repository<MedicationCatalogEntity>,
  ) {}

  async create(
    dto: CreateMedicationCatalogDto,
  ): Promise<MedicationCatalogEntity> {
    const entity = this.repository.create(dto);
    return this.repository.save(entity);
  }

  async findAll(): Promise<MedicationCatalogEntity[]> {
    return this.repository.find({ order: { name: 'ASC' } });
  }

  async search(
    query: string,
    limit: number = 15,
  ): Promise<MedicationCatalogEntity[]> {
    return this.repository
      .createQueryBuilder('med')
      .where('med.isActive = :isActive', { isActive: true })
      .andWhere(
        '(med.dciName ILIKE :q OR med.name ILIKE :q OR med.nameAr ILIKE :q OR med.genericName ILIKE :q OR med.nomenclatureCode ILIKE :q)',
        { q: `%${query}%` },
      )
      .orderBy(
        `CASE WHEN med."dciName" ILIKE :exact THEN 0 WHEN med."dciName" ILIKE :prefix THEN 1 WHEN med."name" ILIKE :exact THEN 2 ELSE 3 END`,
        'ASC',
      )
      .addOrderBy('med.name', 'ASC')
      .setParameter('exact', query)
      .setParameter('prefix', `${query}%`)
      .take(limit)
      .getMany();
  }

  async findByNomenclatureCode(
    code: string,
  ): Promise<MedicationCatalogEntity | null> {
    return this.repository.findOne({
      where: { nomenclatureCode: code, isActive: true },
    });
  }

  async findByTherapeuticClass(
    therapeuticClass: string,
  ): Promise<MedicationCatalogEntity[]> {
    return this.repository.find({
      where: { therapeuticClass, isActive: true },
      order: { name: 'ASC' },
    });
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
