import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MedicalCatalogEntity } from './entity/medical_catalog.entity';
import { ClinicCatalogItemEntity } from './entity/clinic_catalog_item.entity';
import { catalog_item_type } from 'src/common/enum/all.enum';
import { CreateMedicalCatalogDto } from './dto/create-medical-catalog.dto';
import { CreateClinicCatalogItemDto } from './dto/create-clinic-catalog-item.dto';
import { UpdateClinicCatalogItemDto } from './dto/update-clinic-catalog-item.dto';

@Injectable()
export class MedicalCatalogRepository {
  constructor(
    @InjectRepository(MedicalCatalogEntity)
    private readonly globalRepo: Repository<MedicalCatalogEntity>,
    @InjectRepository(ClinicCatalogItemEntity)
    private readonly clinicRepo: Repository<ClinicCatalogItemEntity>,
  ) {}

  private buildSearchText(
    labelFr: string,
    synonyms?: string[],
    code?: string,
  ): string {
    return [labelFr, ...(synonyms || []), code].filter(Boolean).join(' ');
  }

  async search(
    query: string,
    type: catalog_item_type,
    clinicId?: string,
    limit: number = 15,
    category?: string,
  ): Promise<any[]> {
    const trimmedQuery = (query || '').trim();
    const searchTerm = `%${trimmedQuery}%`;

    // 1. Search Clinic Items if clinicId provided (ranked by usageCount DESC, then labelFr)
    let clinicItems: ClinicCatalogItemEntity[] = [];
    if (clinicId) {
      let qb = this.clinicRepo
        .createQueryBuilder('c')
        .where('c.clinicId = :clinicId', { clinicId })
        .andWhere('c.type = :type', { type })
        .andWhere('c.isActive = true');

      if (category) {
        qb = qb.andWhere('c.category = :category', { category });
      }

      if (trimmedQuery) {
        qb = qb.andWhere(
          '(c.labelFr ILIKE :q OR c.searchText ILIKE :q OR c.code ILIKE :q)',
          { q: searchTerm },
        );
      }

      clinicItems = await qb
        .orderBy('c.usageCount', 'DESC')
        .addOrderBy('c.labelFr', 'ASC')
        .take(limit)
        .getMany();
    }

    // 2. Search Global Catalog (ranked by exact > prefix > contains)
    let globalQb = this.globalRepo
      .createQueryBuilder('g')
      .where('g.type = :type', { type })
      .andWhere('g.isActive = true')
      .andWhere("g.status = 'ACTIVE'");

    if (category) {
      globalQb = globalQb.andWhere('g.category = :category', { category });
    }

    if (trimmedQuery) {
      globalQb = globalQb
        .andWhere(
          '(g.labelFr ILIKE :q OR g.searchText ILIKE :q OR g.code ILIKE :q)',
          { q: searchTerm },
        )
        .orderBy(
          `CASE
            WHEN g.labelFr ILIKE :exact THEN 0
            WHEN g.code ILIKE :exact THEN 0
            WHEN g.labelFr ILIKE :prefix THEN 1
            WHEN g.code ILIKE :prefix THEN 1
            ELSE 2
          END`,
          'ASC',
        )
        .addOrderBy('g.labelFr', 'ASC')
        .setParameter('exact', trimmedQuery)
        .setParameter('prefix', `${trimmedQuery}%`);
    } else {
      globalQb = globalQb.orderBy('g.labelFr', 'ASC');
    }

    const globalItems = await globalQb.take(limit).getMany();

    // 3. Combine clinic (custom) + global items, keeping clinic on top
    const results = [
      ...clinicItems.map((c) => ({ ...c, source: 'clinic' })),
      ...globalItems.map((g) => ({ ...g, source: 'global' })),
    ];

    return results.slice(0, limit);
  }

  async findGlobalById(id: string): Promise<MedicalCatalogEntity | null> {
    return this.globalRepo.findOne({ where: { id } });
  }

  async findClinicById(id: string): Promise<ClinicCatalogItemEntity | null> {
    return this.clinicRepo.findOne({ where: { id } });
  }

  async findSimilarGlobal(
    type: catalog_item_type,
    labelFr: string,
    threshold: number = 0.4,
  ): Promise<MedicalCatalogEntity[]> {
    return this.globalRepo
      .createQueryBuilder('g')
      .where('g.type = :type', { type })
      .andWhere('g.isActive = true')
      .andWhere('similarity(g.labelFr, :label) > :threshold', {
        label: labelFr,
        threshold,
      })
      .orderBy('similarity(g.labelFr, :label)', 'DESC')
      .setParameter('label', labelFr)
      .take(3)
      .getMany();
  }

  async findSimilarClinic(
    clinicId: string,
    type: catalog_item_type,
    labelFr: string,
    threshold: number = 0.4,
  ): Promise<ClinicCatalogItemEntity[]> {
    return this.clinicRepo
      .createQueryBuilder('c')
      .where('c.clinicId = :clinicId', { clinicId })
      .andWhere('c.type = :type', { type })
      .andWhere('c.isActive = true')
      .andWhere('similarity(c.labelFr, :label) > :threshold', {
        label: labelFr,
        threshold,
      })
      .orderBy('similarity(c.labelFr, :label)', 'DESC')
      .setParameter('label', labelFr)
      .take(3)
      .getMany();
  }

  async createClinicItem(
    clinicId: string,
    createdBy: string,
    dto: CreateClinicCatalogItemDto,
  ): Promise<ClinicCatalogItemEntity> {
    const searchText = this.buildSearchText(
      dto.labelFr,
      dto.synonyms,
      dto.code,
    );
    const item = this.clinicRepo.create({
      ...dto,
      clinicId,
      createdBy,
      searchText,
      isActive: dto.isActive ?? true,
      usageCount: 0,
    });
    return this.clinicRepo.save(item);
  }

  async updateClinicItem(
    id: string,
    clinicId: string,
    dto: UpdateClinicCatalogItemDto,
  ): Promise<ClinicCatalogItemEntity> {
    const item = await this.clinicRepo.findOne({ where: { id, clinicId } });
    if (!item) {
      throw new NotFoundException(`Clinic catalog item ${id} not found`);
    }

    Object.assign(item, dto);
    item.searchText = this.buildSearchText(
      item.labelFr,
      item.synonyms,
      item.code,
    );
    return this.clinicRepo.save(item);
  }

  async deleteClinicItem(id: string, clinicId: string): Promise<void> {
    const item = await this.clinicRepo.findOne({ where: { id, clinicId } });
    if (!item) {
      throw new NotFoundException(`Clinic catalog item ${id} not found`);
    }
    item.isActive = false;
    await this.clinicRepo.save(item);
  }

  async incrementUsage(id: string): Promise<void> {
    await this.clinicRepo.increment({ id }, 'usageCount', 1);
  }

  async findAllClinicItems(
    clinicId: string,
    type?: catalog_item_type,
  ): Promise<any[]> {
    let qb = this.clinicRepo
      .createQueryBuilder('c')
      .leftJoin('user', 'u', 'u.id = c.createdBy')
      .addSelect(['u.firstName', 'u.lastName', 'u.email'])
      .where('c.clinicId = :clinicId', { clinicId })
      .andWhere('c.isActive = true');

    if (type) {
      qb = qb.andWhere('c.type = :type', { type });
    }

    const { entities, raw } = await qb
      .orderBy('c.usageCount', 'DESC')
      .addOrderBy('c.labelFr', 'ASC')
      .getRawAndEntities();

    return entities.map((entity, i) => ({
      ...entity,
      creatorName:
        raw[i]?.u_firstName || raw[i]?.u_lastName
          ? `${raw[i].u_firstName || ''} ${raw[i].u_lastName || ''}`.trim()
          : null,
    }));
  }

  async createGlobal(
    dto: CreateMedicalCatalogDto,
  ): Promise<MedicalCatalogEntity> {
    const searchText = this.buildSearchText(
      dto.labelFr,
      dto.synonyms,
      dto.code,
    );
    const item = this.globalRepo.create({
      ...dto,
      searchText,
      status: dto.status || 'ACTIVE',
      isActive: dto.isActive ?? true,
    });
    return this.globalRepo.save(item);
  }
}
