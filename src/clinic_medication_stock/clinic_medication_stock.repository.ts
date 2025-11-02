import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicMedicationStockEntity } from './entity/clinic_medication_stock.entity';
import { CreateClinicMedicationStockDto } from './dto/create-clinic_medication_stock.dto';
import { UpdateClinicMedicationStockDto } from './dto/update-clinic_medication_stock.dto';

@Injectable()
export class ClinicMedicationStockRepository {
  constructor(
    @InjectRepository(ClinicMedicationStockEntity, 'globalDB')
    private readonly repository: Repository<ClinicMedicationStockEntity>,
  ) {}

  async create(
    dto: CreateClinicMedicationStockDto,
  ): Promise<ClinicMedicationStockEntity> {
    const entity = this.repository.create(dto as any);
    return this.repository.save(entity as any);
  }

  async findAll(): Promise<ClinicMedicationStockEntity[]> {
    return this.repository.find({ order: { createdAt: 'DESC' } });
  }

  async findOne(id: string): Promise<ClinicMedicationStockEntity> {
    const found = await this.repository.findOne({ where: { id } });
    if (!found) throw new NotFoundException('Medication stock item not found');
    return found;
  }

  async update(
    id: string,
    dto: UpdateClinicMedicationStockDto,
  ): Promise<ClinicMedicationStockEntity> {
    const existing = await this.findOne(id);
    Object.assign(existing, dto);
    return this.repository.save(existing);
  }

  async remove(id: string): Promise<void> {
    const res = await this.repository.delete(id);
    if (!res.affected)
      throw new NotFoundException('Medication stock item not found');
  }
}
