import { Injectable } from '@nestjs/common';
import { PrescriptionTemplateRepository } from './prescription_template.repository';
import { PrescriptionTemplateEntity } from './entity/prescription_template.entity';
import { CreatePrescriptionTemplateDto } from './dto/create-prescription_template.dto';
import { UpdatePrescriptionTemplateDto } from './dto/update-prescription_template.dto';
import { medical_specialty } from 'src/common/enum/all.enum';

@Injectable()
export class PrescriptionTemplateService {
  constructor(private readonly repository: PrescriptionTemplateRepository) {}

  async create(
    dto: CreatePrescriptionTemplateDto,
  ): Promise<PrescriptionTemplateEntity> {
    return this.repository.create(dto);
  }

  async findAll(): Promise<PrescriptionTemplateEntity[]> {
    return this.repository.findAll();
  }

  async findBySpecialty(
    specialty: medical_specialty,
  ): Promise<PrescriptionTemplateEntity[]> {
    return this.repository.findBySpecialty(specialty);
  }

  async findByDoctor(doctorId: string): Promise<PrescriptionTemplateEntity[]> {
    return this.repository.findByDoctor(doctorId);
  }

  async findByClinic(clinicId: string): Promise<PrescriptionTemplateEntity[]> {
    return this.repository.findByClinic(clinicId);
  }

  async findOne(id: string): Promise<PrescriptionTemplateEntity> {
    return this.repository.findOne(id);
  }

  async update(
    id: string,
    dto: UpdatePrescriptionTemplateDto,
  ): Promise<PrescriptionTemplateEntity> {
    const { items, ...updateData } = dto;
    return this.repository.update(id, updateData as any);
  }

  async remove(id: string): Promise<void> {
    return this.repository.remove(id);
  }

  async incrementUsage(id: string): Promise<void> {
    return this.repository.incrementUsageCount(id);
  }

  async search(query: string): Promise<PrescriptionTemplateEntity[]> {
    return this.repository.search(query);
  }
}
