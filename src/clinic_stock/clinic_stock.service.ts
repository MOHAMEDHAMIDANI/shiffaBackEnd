import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicStockEntity } from './entity/clinic_stock.entity';
import { CreateClinicStockDto } from './dto/create-clinic_stock.dto';
import { UpdateClinicStockDto } from './dto/update-clinic_stock.dto';

@Injectable()
export class ClinicStockService {
  constructor(
    @InjectRepository(ClinicStockEntity, 'globalDB')
    private readonly repo: Repository<ClinicStockEntity>,
  ) {}

  async create(dto: CreateClinicStockDto): Promise<ClinicStockEntity> {
    const entity = this.repo.create(dto as any);
    return this.repo.save(entity as any);
  }

  async findAll(): Promise<ClinicStockEntity[]> {
    return this.repo.find({ order: { createdAt: 'DESC' } });
  }

  async findOne(id: string): Promise<ClinicStockEntity> {
    const found = await this.repo.findOne({ where: { id } });
    if (!found) throw new NotFoundException('Clinic stock item not found');
    return found;
  }

  async update(
    id: string,
    dto: UpdateClinicStockDto,
  ): Promise<ClinicStockEntity> {
    const existing = await this.findOne(id);
    Object.assign(existing, dto);
    return this.repo.save(existing);
  }

  async remove(id: string): Promise<void> {
    const res = await this.repo.delete(id);
    if (!res.affected)
      throw new NotFoundException('Clinic stock item not found');
  }
}
