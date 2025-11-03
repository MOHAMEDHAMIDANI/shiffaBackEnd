import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { ClinicMedicationStockEntity } from './entity/clinic_medication_stock.entity';
import { CreateClinicMedicationStockDto } from './dto/create-clinic_medication_stock.dto';
import { UpdateClinicMedicationStockDto } from './dto/update-clinic_medication_stock.dto';
import { Injectable, NotFoundException } from '@nestjs/common';
@Injectable()
export class ClinicMedicationStockRepository {
    constructor(
        @InjectRepository(ClinicMedicationStockEntity)
        private readonly clinicMedicationStockRepository: Repository<ClinicMedicationStockEntity>,
    ) { }
    async create(
        dto: CreateClinicMedicationStockDto,
    ): Promise<ClinicMedicationStockEntity> {
        const entity = this.clinicMedicationStockRepository.create(dto as any);
        return this.clinicMedicationStockRepository.save(entity as any);
    }

    async findAll(): Promise<ClinicMedicationStockEntity[]> {
        return this.clinicMedicationStockRepository.find({ order: { createdAt: 'DESC' } });
    }

    async findOne(id: string): Promise<ClinicMedicationStockEntity> {
        const found = await this.clinicMedicationStockRepository.findOne({ where: { id } });
        if (!found) throw new NotFoundException('Medication stock item not found');
        return found;
    }

    async update(
        id: string,
        dto: UpdateClinicMedicationStockDto,
    ): Promise<ClinicMedicationStockEntity> {
        const existing = await this.findOne(id);
        Object.assign(existing, dto);
        return this.clinicMedicationStockRepository.save(existing);
    }

    async remove(id: string): Promise<void> {
        const res = await this.clinicMedicationStockRepository.delete(id);
        if (!res.affected)
            throw new NotFoundException('Medication stock item not found');
    }
}
