import { Injectable } from '@nestjs/common';
import { ClinicStockEntity } from './entity/clinic_stock.entity';
import { CreateClinicStockDto } from './dto/create-clinic_stock.dto';
import { UpdateClinicStockDto } from './dto/update-clinic_stock.dto';
import { ClinicStockRepository } from './clinic_stock.repository';

@Injectable()
export class ClinicStockService {
  constructor(private readonly repository: ClinicStockRepository) {}

  async create(dto: CreateClinicStockDto): Promise<ClinicStockEntity> {
    return this.repository.create(dto);
  }

  async findAll(): Promise<ClinicStockEntity[]> {
    return this.repository.findAll();
  }

  async findByClinicId(clinicId: string): Promise<ClinicStockEntity[]> {
    return this.repository.findByClinicId(clinicId);
  }

  async findByBranchId(branchId: string): Promise<ClinicStockEntity[]> {
    return this.repository.findByBranchId(branchId);
  }

  async findOne(id: string): Promise<ClinicStockEntity> {
    return this.repository.findOne(id);
  }

  async update(
    id: string,
    dto: UpdateClinicStockDto,
  ): Promise<ClinicStockEntity> {
    return this.repository.update(id, dto);
  }

  async remove(id: string): Promise<void> {
    return this.repository.remove(id);
  }
}
