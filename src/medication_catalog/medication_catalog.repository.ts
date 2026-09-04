import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MedicationCatalogEntity } from './entity/medication_catalog.entity';
import { ClinicMedicationEntity } from './entity/clinic_medication.entity';
import { CreateMedicationCatalogDto } from './dto/create-medication_catalog.dto';
import { UpdateMedicationCatalogDto } from './dto/update-medication_catalog.dto';

@Injectable()
export class MedicationCatalogRepository {
  constructor(
    @InjectRepository(MedicationCatalogEntity)
    private readonly repository: Repository<MedicationCatalogEntity>,
    @InjectRepository(ClinicMedicationEntity)
    private readonly clinicMedicationRepo: Repository<ClinicMedicationEntity>,
  ) {}

  async create(
    dto: CreateMedicationCatalogDto,
  ): Promise<MedicationCatalogEntity> {
    const entity = this.repository.create(dto);
    return this.repository.save(entity);
  }

  async createPrivate(
    clinicId: string,
    createdBy: string,
    dto: any,
  ): Promise<ClinicMedicationEntity> {
    const entity = this.clinicMedicationRepo.create({
      ...dto,
      clinicId,
      createdBy,
    });
    return this.clinicMedicationRepo.save(entity) as any;
  }

  async findAllPrivate(clinicId: string): Promise<ClinicMedicationEntity[]> {
    return this.clinicMedicationRepo.find({
      where: { clinicId, isActive: true },
      order: { nom_de_marque: 'ASC' },
    });
  }

  async updatePrivate(
    id: string,
    clinicId: string,
    dto: any,
  ): Promise<ClinicMedicationEntity> {
    const entity = await this.clinicMedicationRepo.findOne({
      where: { id, clinicId },
    });
    if (!entity) throw new NotFoundException('Private medication not found');
    Object.assign(entity, dto);
    return this.clinicMedicationRepo.save(entity);
  }

  async removePrivate(id: string, clinicId: string): Promise<void> {
    const entity = await this.clinicMedicationRepo.findOne({
      where: { id, clinicId },
    });
    if (!entity) throw new NotFoundException('Private medication not found');
    entity.isActive = false;
    await this.clinicMedicationRepo.save(entity);
  }

  async findAll(): Promise<MedicationCatalogEntity[]> {
    return this.repository.find({ order: { nom_de_marque: 'ASC' } });
  }

  async search(
    query: string,
    limit: number = 15,
    clinicId?: string,
  ): Promise<any[]> {
    const searchTerm = `%${query}%`;
    const exactQuery = query;
    const prefixQuery = `${query}%`;

    // 1. Search Global Catalog (Verified)
    const globalQuery = this.repository
      .createQueryBuilder('med')
      .where('med.isActive = :isActive', { isActive: true })
      .andWhere('(med.dci ILIKE :q OR med.nom_de_marque ILIKE :q)', {
        q: searchTerm,
      })
      .orderBy(
        `CASE
          WHEN med.nom_de_marque ILIKE :exact THEN 0
          WHEN med.dci ILIKE :exact THEN 1
          WHEN med.nom_de_marque ILIKE :prefix THEN 2
          WHEN med.dci ILIKE :prefix THEN 3
          ELSE 4
        END`,
        'ASC',
      )
      .addOrderBy('med.nom_de_marque', 'ASC')
      .setParameter('exact', exactQuery)
      .setParameter('prefix', prefixQuery)
      .take(limit);

    const globalMedications = await globalQuery.getMany();

    // 2. Search Clinic's Private Catalog (Personal)
    let privateMedications: any[] = [];
    if (clinicId) {
      privateMedications = await this.clinicMedicationRepo
        .createQueryBuilder('priv')
        .where('priv.clinicId = :clinicId', { clinicId })
        .andWhere('priv.isActive = :isActive', { isActive: true })
        .andWhere('(priv.dci ILIKE :q OR priv.nom_de_marque ILIKE :q)', {
          q: searchTerm,
        })
        .orderBy('priv.nom_de_marque', 'ASC')
        .take(limit)
        .getMany();
    }

    // Combine results and add source field, mapping nom_de_marque to name and dci to genericName
    const results = [
      ...privateMedications.map((m) => ({
        ...m,
        source: 'personal',
        name: m.nom_de_marque,
        genericName: m.dci,
      })),
      ...globalMedications.map((m) => ({
        ...m,
        source: 'verified',
        name: m.nom_de_marque,
        genericName: m.dci,
      })),
    ];

    // Final limit and return
    return results.slice(0, limit);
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
