import { Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { ClinicStockEntity } from './entity/clinic_stock.entity';
import { ClinicStockMovementEntity } from './entity/clinic_stock_movement.entity';
import { ClinicStockAuditEntity } from './entity/clinic_stock_audit.entity';
import { CreateClinicStockDto } from './dto/create-clinic_stock.dto';
import { UpdateClinicStockDto } from './dto/update-clinic_stock.dto';
import { CreateClinicStockMovementDto } from './dto/create-clinic_stock_movement.dto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { stock_movement_type } from 'src/common/enum/all.enum';

@Injectable()
export class ClinicStockRepository {
  constructor(
    @InjectRepository(ClinicStockEntity)
    private readonly clinicStockRepository: Repository<ClinicStockEntity>,
    @InjectRepository(ClinicStockMovementEntity)
    private readonly stockMovementRepository: Repository<ClinicStockMovementEntity>,
    @InjectRepository(ClinicStockAuditEntity)
    private readonly auditRepository: Repository<ClinicStockAuditEntity>,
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

  async createMovement(
    dto: CreateClinicStockMovementDto,
  ): Promise<ClinicStockMovementEntity> {
    const movement = this.stockMovementRepository.create(dto as any);
    return this.stockMovementRepository.save(movement as any);
  }

  async updateMovement(id: string, attrs: Partial<ClinicStockMovementEntity>) {
    await this.stockMovementRepository.update(id, attrs);
  }

  async findMovementHistory(
    itemId: string,
  ): Promise<ClinicStockMovementEntity[]> {
    return this.stockMovementRepository.find({
      where: { itemId },
      relations: ['user', 'recipientUser', 'returnedByUser'],
      order: { createdAt: 'DESC' },
    });
  }

  async remove(id: string): Promise<void> {
    const res = await this.clinicStockRepository.delete(id);
    if (!res.affected)
      throw new NotFoundException('Clinic stock item not found');
  }

  async findOneMovement(id: string): Promise<ClinicStockMovementEntity> {
    return this.stockMovementRepository.findOne({ where: { id } });
  }

  async findClinicWithOwner(clinicId: string) {
    return this.clinicStockRepository.manager
      .getRepository('ClinicEntity')
      .findOne({
        where: { id: clinicId },
        relations: ['owner'],
      });
  }

  async createAudit(
    data: Partial<ClinicStockAuditEntity>,
  ): Promise<ClinicStockAuditEntity> {
    const audit = this.auditRepository.create(data);
    return this.auditRepository.save(audit);
  }

  async findPendingReturns(
    branchId: string,
  ): Promise<ClinicStockMovementEntity[]> {
    return this.stockMovementRepository.find({
      where: {
        branchId,
        needsReturn: true,
        isReturned: false,
        type: stock_movement_type.WITHDRAW,
      },
      relations: ['user', 'recipientUser'],
      order: { createdAt: 'DESC' },
    });
  }

  async findAuditLog(branchId: string): Promise<ClinicStockAuditEntity[]> {
    return this.auditRepository.find({
      where: { branchId },
      relations: ['user'],
      order: { createdAt: 'DESC' },
    });
  }
}
