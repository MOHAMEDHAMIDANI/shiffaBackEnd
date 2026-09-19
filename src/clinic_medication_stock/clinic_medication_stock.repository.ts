import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { ClinicMedicationStockEntity } from './entity/clinic_medication_stock.entity';
import { ClinicStockMovementEntity } from 'src/clinic_stock/entity/clinic_stock_movement.entity';
import { ClinicStockAuditEntity } from 'src/clinic_stock/entity/clinic_stock_audit.entity';
import { CreateClinicMedicationStockDto } from './dto/create-clinic_medication_stock.dto';
import { UpdateClinicMedicationStockDto } from './dto/update-clinic_medication_stock.dto';
import { CreateClinicStockMovementDto } from 'src/clinic_stock/dto/create-clinic_stock_movement.dto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { stock_item_type, stock_status } from 'src/common/enum/all.enum';

@Injectable()
export class ClinicMedicationStockRepository {
  constructor(
    @InjectRepository(ClinicMedicationStockEntity)
    private readonly clinicMedicationStockRepository: Repository<ClinicMedicationStockEntity>,
    @InjectRepository(ClinicStockMovementEntity)
    private readonly stockMovementRepository: Repository<ClinicStockMovementEntity>,
    @InjectRepository(ClinicStockAuditEntity)
    private readonly auditRepository: Repository<ClinicStockAuditEntity>,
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
      relations: ['medication'],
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
    if (dto.medicationId === null) {
      existing.medication = null;
    }
    await this.clinicMedicationStockRepository.save(existing);
    return this.findOne(id);
  }

  async createMovement(
    dto: CreateClinicStockMovementDto,
  ): Promise<ClinicStockMovementEntity> {
    const movement = this.stockMovementRepository.create(dto as any);
    return this.stockMovementRepository.save(movement as any);
  }

  async updateMovement(id: string, attrs: Partial<ClinicStockMovementEntity>) {
    await this.stockMovementRepository.update(id, attrs);
  }

  async remove(id: string): Promise<void> {
    const res = await this.clinicMedicationStockRepository.delete(id);
    if (!res.affected)
      throw new NotFoundException('Medication stock item not found');
  }

  async createAudit(
    data: Partial<ClinicStockAuditEntity>,
  ): Promise<ClinicStockAuditEntity> {
    const audit = this.auditRepository.create(data);
    return this.auditRepository.save(audit);
  }

  async findOneMovement(id: string): Promise<ClinicStockMovementEntity> {
    return this.stockMovementRepository.findOne({ where: { id } });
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

  async findMovementHistory(itemId: string) {
    return this.stockMovementRepository.find({
      where: { itemId, itemType: stock_item_type.MEDICATION },
      relations: ['user', 'recipientUser', 'returnedByUser'],
      order: { createdAt: 'DESC' },
    });
  }
}
