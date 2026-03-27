import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { ClinicMedicationStockEntity } from './entity/clinic_medication_stock.entity';
import { CreateClinicMedicationStockDto } from './dto/create-clinic_medication_stock.dto';
import { UpdateClinicMedicationStockDto } from './dto/update-clinic_medication_stock.dto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { stock_status } from 'src/common/enum/all.enum';

@Injectable()
export class ClinicMedicationStockRepository {
  constructor(
    @InjectRepository(ClinicMedicationStockEntity)
    private readonly clinicMedicationStockRepository: Repository<ClinicMedicationStockEntity>,
  ) {}

  async create(
    dto: CreateClinicMedicationStockDto,
  ): Promise<ClinicMedicationStockEntity> {
    const entity = this.clinicMedicationStockRepository.create(dto);
    return this.clinicMedicationStockRepository.save(entity);
  }

  async findAll(): Promise<ClinicMedicationStockEntity[]> {
    return this.clinicMedicationStockRepository.find({
      relations: ['medication'],
      order: { createdAt: 'DESC' },
    });
  }

  async findByClinicId(
    clinicId: string,
  ): Promise<ClinicMedicationStockEntity[]> {
    return this.clinicMedicationStockRepository.find({
      where: { clinicId },
      relations: ['medication'],
      order: { createdAt: 'DESC' },
    });
  }

  async findByBranchId(
    branchId: string,
  ): Promise<ClinicMedicationStockEntity[]> {
    return this.clinicMedicationStockRepository.find({
      where: { branchId },
      relations: ['medication'],
      order: { createdAt: 'DESC' },
    });
  }

  async findOne(id: string): Promise<ClinicMedicationStockEntity> {
    const found = await this.clinicMedicationStockRepository.findOne({
      where: { id },
    });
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

  async findByClinicAndMedicationId(
    clinicId: string,
    medicationId: string,
  ): Promise<ClinicMedicationStockEntity | null> {
    return this.clinicMedicationStockRepository.findOne({
      where: { clinicId, medicationId, status: stock_status.IN_STOCK },
    });
  }

  async findByClinicAndMedicationName(
    clinicId: string,
    medicationName: string,
  ): Promise<ClinicMedicationStockEntity | null> {
    return this.clinicMedicationStockRepository
      .createQueryBuilder('stock')
      .innerJoinAndSelect('stock.medication', 'medication')
      .where('stock.clinicId = :clinicId', { clinicId })
      .andWhere(
        '(medication.nom_de_marque ILIKE :name OR medication.dci ILIKE :name)',
        { name: medicationName },
      )
      .andWhere('stock.status != :expired', { expired: stock_status.EXPIRED })
      .andWhere('stock.status != :discontinued', {
        discontinued: stock_status.DISCONTINUED,
      })
      .getOne();
  }

  async deductStock(
    id: string,
    quantity: number,
  ): Promise<ClinicMedicationStockEntity> {
    const stock = await this.findOne(id);
    stock.quantity = Math.max(0, stock.quantity - quantity);

    if (stock.quantity === 0) {
      stock.status = stock_status.OUT_OF_STOCK;
    } else if (stock.quantity <= stock.threshold) {
      stock.status = stock_status.LOW_STOCK;
    }

    return this.clinicMedicationStockRepository.save(stock);
  }

  async findClinicWithOwner(clinicId: string) {
    return this.clinicMedicationStockRepository.manager
      .getRepository('ClinicEntity')
      .findOne({
        where: { id: clinicId },
        relations: ['owner'],
      });
  }
}
