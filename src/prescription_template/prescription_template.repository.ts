import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PrescriptionTemplateEntity } from './entity/prescription_template.entity';
import { PrescriptionTemplateItemEntity } from './entity/prescription_template_item.entity';
import { CreatePrescriptionTemplateDto } from './dto/create-prescription_template.dto';
import { medical_specialty } from 'src/common/enum/all.enum';
import { resolveSpecialty } from 'src/specialty/catalog/specialty-catalog.service';

@Injectable()
export class PrescriptionTemplateRepository {
  constructor(
    @InjectRepository(PrescriptionTemplateEntity)
    private readonly templateRepo: Repository<PrescriptionTemplateEntity>,
    @InjectRepository(PrescriptionTemplateItemEntity)
    private readonly itemRepo: Repository<PrescriptionTemplateItemEntity>,
  ) {}

  async create(
    dto: CreatePrescriptionTemplateDto,
  ): Promise<PrescriptionTemplateEntity> {
    const { items, ...templateData } = dto;

    const template = this.templateRepo.create(templateData);
    const saved = await this.templateRepo.save(template);

    if (items && items.length > 0) {
      const itemEntities = items.map((item, index) =>
        this.itemRepo.create({
          ...item,
          templateId: saved.id,
          sequenceNumber: item.sequenceNumber ?? index + 1,
        }),
      );
      await this.itemRepo.save(itemEntities);
    }

    return this.findOne(saved.id);
  }

  async findAll(): Promise<PrescriptionTemplateEntity[]> {
    return this.templateRepo.find({
      where: { isActive: true },
      relations: ['items'],
      order: { specialty: 'ASC', usageCount: 'DESC' },
    });
  }

  async findBySpecialty(
    specialty: medical_specialty,
  ): Promise<PrescriptionTemplateEntity[]> {
    return this.templateRepo.find({
      where: { specialty: resolveSpecialty(specialty) ?? specialty, isActive: true },
      relations: ['items'],
      order: { usageCount: 'DESC' },
    });
  }

  async findByDoctor(doctorId: string): Promise<PrescriptionTemplateEntity[]> {
    return this.templateRepo.find({
      where: [
        { createdByDoctorId: doctorId, isActive: true },
        { isGlobal: true, isActive: true },
      ],
      relations: ['items'],
      order: { usageCount: 'DESC' },
    });
  }

  async findByClinic(clinicId: string): Promise<PrescriptionTemplateEntity[]> {
    return this.templateRepo.find({
      where: [
        { clinicId, isActive: true },
        { isGlobal: true, isActive: true },
      ],
      relations: ['items'],
      order: { specialty: 'ASC', usageCount: 'DESC' },
    });
  }

  async findOne(id: string): Promise<PrescriptionTemplateEntity> {
    const found = await this.templateRepo.findOne({
      where: { id },
      relations: ['items'],
    });
    if (!found) throw new NotFoundException('Prescription template not found');
    return found;
  }

  async update(
    id: string,
    data: Partial<PrescriptionTemplateEntity>,
  ): Promise<PrescriptionTemplateEntity> {
    const existing = await this.findOne(id);
    Object.assign(existing, data);
    return this.templateRepo.save(existing);
  }

  async remove(id: string): Promise<void> {
    const existing = await this.findOne(id);
    existing.isActive = false;
    await this.templateRepo.save(existing);
  }

  async incrementUsageCount(id: string): Promise<void> {
    await this.templateRepo.increment({ id }, 'usageCount', 1);
  }

  async search(query: string): Promise<PrescriptionTemplateEntity[]> {
    return this.templateRepo
      .createQueryBuilder('template')
      .leftJoinAndSelect('template.items', 'items')
      .where('template.isActive = :isActive', { isActive: true })
      .andWhere(
        '(template.name ILIKE :query OR template.diagnosis ILIKE :query OR template.description ILIKE :query)',
        { query: `%${query}%` },
      )
      .orderBy('template.usageCount', 'DESC')
      .getMany();
  }
}
