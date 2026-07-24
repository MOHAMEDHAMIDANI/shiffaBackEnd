import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { ClinicStockEntity } from './entity/clinic_stock.entity';
import { CreateClinicStockDto } from './dto/create-clinic_stock.dto';
import { UpdateClinicStockDto } from './dto/update-clinic_stock.dto';
import { Injectable, NotFoundException } from '@nestjs/common';
@Injectable()
export class ClinicStockRepository {
  constructor(
    @InjectRepository(ClinicStockEntity)
    private readonly clinicStockRepository: Repository<ClinicStockEntity>,
  ) {}
  async create(dto: CreateClinicStockDto): Promise<ClinicStockEntity> {
    const entity = this.clinicStockRepository.create(dto);
    return this.clinicStockRepository.save(entity);
  }

  async findAll(): Promise<ClinicStockEntity[]> {
    return this.clinicStockRepository.find({ order: { createdAt: 'DESC' } });
  }

  async findByClinicId(clinicId: string): Promise<ClinicStockEntity[]> {
    return this.clinicStockRepository.find({
      where: { clinicId },
      order: { createdAt: 'DESC' },
    });
  }

  async findByBranchId(branchId: string): Promise<ClinicStockEntity[]> {
    return this.clinicStockRepository.find({
      where: { branchId },
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string): Promise<ClinicStockEntity> {
    const found = await this.clinicStockRepository.findOne({ where: { id } });
    if (!found) throw new NotFoundException('Clinic stock item not found');
    return found;
  }

  async update(
    id: string,
    dto: UpdateClinicStockDto,
  ): Promise<ClinicStockEntity> {
    const existing = await this.findOne(id);
    Object.assign(existing, dto);
    return this.clinicStockRepository.save(existing);
  }

  async remove(id: string): Promise<void> {
    const res = await this.clinicStockRepository.delete(id);
    if (!res.affected)
      throw new NotFoundException('Clinic stock item not found');
  }

  async findClinicWithOwner(clinicId: string) {
    return this.clinicStockRepository.manager
      .getRepository('ClinicEntity')
      .findOne({
        where: { id: clinicId },
        relations: ['owner'],
      });
  }
}
