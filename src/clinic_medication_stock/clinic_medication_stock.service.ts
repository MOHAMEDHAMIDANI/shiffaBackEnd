import { Injectable } from '@nestjs/common';
import { ClinicMedicationStockEntity } from './entity/clinic_medication_stock.entity';
import { CreateClinicMedicationStockDto } from './dto/create-clinic_medication_stock.dto';
import { UpdateClinicMedicationStockDto } from './dto/update-clinic_medication_stock.dto';
import { ClinicMedicationStockRepository } from './clinic_medication_stock.repository';

@Injectable()
export class ClinicMedicationStockService {
  constructor(private readonly repository: ClinicMedicationStockRepository) {}

  async create(
    dto: CreateClinicMedicationStockDto,
  ): Promise<ClinicMedicationStockEntity> {
    return this.repository.create(dto);
  }

  async findAll(): Promise<ClinicMedicationStockEntity[]> {
    return this.repository.findAll();
  }

  async findByClinicId(
    clinicId: string,
  ): Promise<ClinicMedicationStockEntity[]> {
    return this.repository.findByClinicId(clinicId);
  }

  async findByBranchId(
    branchId: string,
  ): Promise<ClinicMedicationStockEntity[]> {
    return this.repository.findByBranchId(branchId);
  }

  async findOne(id: string): Promise<ClinicMedicationStockEntity> {
    return this.repository.findOne(id);
  }

  async update(
    id: string,
    dto: UpdateClinicMedicationStockDto,
  ): Promise<ClinicMedicationStockEntity> {
    return this.repository.update(id, dto);
  }

  async remove(id: string): Promise<void> {
    return this.repository.remove(id);
  }
}
