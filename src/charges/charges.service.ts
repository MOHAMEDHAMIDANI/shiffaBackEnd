import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, Between } from 'typeorm';
import { ChargeStatus, PaymentMethod } from './charge.enums';
import { ChargeEntity } from './charge.entity';
import { ChargeItemEntity } from './charge-item.entity';
import { ChargePaymentEntity } from './charge-payment.entity';
import { ChargePresetEntity } from './charge-preset.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import {
  CreateChargeDto,
  UpdateChargeDto,
  FilterChargesDto,
  RecordPaymentDto,
  ReportQueryDto,
} from './charges.dto';

@Injectable()
export class ChargesService {
  constructor(
    @InjectRepository(ChargeEntity)
    private chargesRepo: Repository<ChargeEntity>,

    @InjectRepository(ChargeItemEntity)
    private chargeItemsRepo: Repository<ChargeItemEntity>,

    @InjectRepository(ChargePaymentEntity)
    private chargePaymentsRepo: Repository<ChargePaymentEntity>,

    @InjectRepository(ChargePresetEntity)
    private chargePresetsRepo: Repository<ChargePresetEntity>,

    @InjectRepository(ClinicEntity)
    private clinicRepo: Repository<ClinicEntity>,

    private dataSource: DataSource,
  ) {}

  // ─── Reference Number Generator ────────────────────────────────────────────

  private async generateReferenceNumber(clinicId: string, branchId?: string): Promise<string> {
    const year = new Date().getFullYear();
    const clinic = await this.clinicRepo.findOne({ where: { id: clinicId } });
    const prefix = clinic?.subdomain?.toUpperCase() || 'FACT';
    
    // Count per branch if provided, otherwise per clinic
    const count = await this.chargesRepo.count({ 
      where: branchId ? { branchId } : { clinicId } 
    });
    const seq = String(count + 1).padStart(5, '0');
    return `${prefix}-${year}-${seq}`;
  }

  // ─── Create ─────────────────────────────────────────────────────────────────

  async create(
    dto: CreateChargeDto,
    createdById: string,
  ): Promise<ChargeEntity> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Validate items total matches amount if items provided
      if (dto.items && dto.items.length > 0) {
        const computedTotal = dto.items.reduce(
          (sum, item) => sum + item.unitPrice * (item.quantity ?? 1),
          0,
        );
        if (Math.abs(computedTotal - dto.amount) > 0.1) {
          throw new BadRequestException(
            `La somme des articles (${computedTotal} DZD) ne correspond pas au montant total (${dto.amount} DZD).`,
          );
        }
      }

      const amountPaid = dto.amountPaid ?? 0;
      let status = ChargeStatus.PENDING;
      if (amountPaid >= dto.amount) {
        status = ChargeStatus.PAID;
      } else if (amountPaid > 0) {
        status = ChargeStatus.PARTIALLY_PAID;
      }

      const referenceNumber = await this.generateReferenceNumber(dto.clinicId, dto.branchId);

      const charge = queryRunner.manager.create(ChargeEntity, {
        ...dto,
        createdById,
        amountPaid: 0, // Will be updated by payments
        status,
        referenceNumber,
        paidAt: status === ChargeStatus.PAID ? new Date() : null,
      });

      const savedCharge = await queryRunner.manager.save(ChargeEntity, charge);

      // Record initial payment if provided
      if (amountPaid > 0) {
        const payment = queryRunner.manager.create(ChargePaymentEntity, {
          chargeId: savedCharge.id,
          amount: amountPaid,
          paymentMethod: dto.paymentMethod || PaymentMethod.CASH,
          paidAt: new Date(),
          notes: 'Initial payment',
        });
        await queryRunner.manager.save(ChargePaymentEntity, payment);
        
        // Update charge amountPaid
        savedCharge.amountPaid = amountPaid;
        await queryRunner.manager.save(ChargeEntity, savedCharge);
      }

      // Save items
      if (dto.items && dto.items.length > 0) {
        const items = dto.items
          .filter((i) => i.label && i.label.trim() !== '')
          .map((itemDto) =>
            queryRunner.manager.create(ChargeItemEntity, {
              ...itemDto,
              chargeId: savedCharge.id,
              total: itemDto.unitPrice * (itemDto.quantity ?? 1),
            }),
          );
        if (items.length > 0) {
          await queryRunner.manager.save(ChargeItemEntity, items);
        }
      }

      await queryRunner.commitTransaction();
      return this.findOne(savedCharge.id);
    } catch (err) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  // ─── Payment Management ──────────────────────────────────────────────────────

  async recordPayment(id: string, dto: RecordPaymentDto): Promise<ChargeEntity> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const charge = await queryRunner.manager.findOne(ChargeEntity, {
        where: { id },
      });
      if (!charge) throw new NotFoundException('Frais non trouvé');

      // 1. Create and save the individual payment record
      const payment = queryRunner.manager.create(ChargePaymentEntity, {
        charge,
        amount: dto.amount,
        paymentMethod: dto.paymentMethod,
        paidAt: new Date(),
      });
      await queryRunner.manager.save(ChargePaymentEntity, payment);

      // 2. Re-calculate total paid from all payments (including the new one)
      const allPayments = await queryRunner.manager.find(ChargePaymentEntity, { 
        where: { chargeId: id } 
      });
      const totalPaid = allPayments.reduce((sum, p) => sum + Number(p.amount), 0);

      // 3. Update Charge cumulative totals and status
      charge.amountPaid = totalPaid;
      
      const totalToPay = Number(charge.amount || 0);
      if (charge.amountPaid >= totalToPay) {
        charge.status = ChargeStatus.PAID;
        charge.paidAt = charge.paidAt || new Date();
      } else if (charge.amountPaid > 0) {
        charge.status = ChargeStatus.PARTIALLY_PAID;
      } else {
        charge.status = ChargeStatus.PENDING;
      }

      const updatedCharge = await queryRunner.manager.save(ChargeEntity, charge);
      await queryRunner.commitTransaction();

      return this.findOne(updatedCharge.id);
    } catch (err) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  // ─── CRUD ────────────────────────────────────────────────────────────────────

  async findAll(clinicId: string, filter: FilterChargesDto) {
    const query = this.chargesRepo
      .createQueryBuilder('charge')
      .leftJoinAndSelect('charge.patient', 'patient')
      .where('charge.clinicId = :clinicId', { clinicId });

    if (filter.branchId) {
      query.andWhere('charge.branchId = :branchId', { branchId: filter.branchId });
    }

    if (filter.status) {
      query.andWhere('charge.status = :status', { status: filter.status });
    }
    // Branch filtering is handled above
    if (filter.fromDate && filter.toDate) {
      query.andWhere('charge.createdAt BETWEEN :from AND :to', {
        from: filter.fromDate,
        to: filter.toDate,
      });
    }

    query.orderBy('charge.createdAt', 'DESC');

    return query.getMany();
  }

  async findOne(id: string): Promise<ChargeEntity> {
    const charge = await this.chargesRepo.findOne({
      where: { id },
      relations: ['items', 'patient', 'branch', 'payments'],
    });
    if (!charge) throw new NotFoundException('Frais non trouvé');
    return charge;
  }

  async update(id: string, dto: UpdateChargeDto): Promise<ChargeEntity> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const charge = await queryRunner.manager.findOne(ChargeEntity, {
        where: { id },
      });
      if (!charge) throw new NotFoundException('Frais non trouvé');

      // 1. Basic Fields Update
      if (dto.type !== undefined) charge.type = dto.type;
      if (dto.notes !== undefined) charge.notes = dto.notes;
      if (dto.dueDate !== undefined) charge.dueDate = new Date(dto.dueDate);
      if (dto.taxRate !== undefined) charge.taxRate = dto.taxRate;
      if (dto.paymentMethod !== undefined) charge.paymentMethod = dto.paymentMethod;

      // 2. Items Update (if provided)
      if (dto.items) {
        // Delete existing items
        await queryRunner.manager.delete(ChargeItemEntity, { chargeId: id });

        // Calculate and save new items
        const newTotal = dto.items.reduce((sum, item) => sum + (item.unitPrice * (item.quantity ?? 1)), 0);
        
        // Final amount including tax
        const finalAmount = newTotal * (1 + (charge.taxRate / 100));

        // Rule: Total cannot be less than what was already paid
        if (finalAmount < Number(charge.amountPaid || 0)) {
          throw new BadRequestException(
            `Le nouveau montant total (${finalAmount} DA) ne peut pas être inférieur au montant déjà payé (${charge.amountPaid} DA).`
          );
        }

        charge.amount = finalAmount;

        const newItems = dto.items.map(itemDto => 
          queryRunner.manager.create(ChargeItemEntity, {
            ...itemDto,
            chargeId: id,
            total: itemDto.unitPrice * (itemDto.quantity ?? 1)
          })
        );
        await queryRunner.manager.save(ChargeItemEntity, newItems);
      }

      // 3. Amount Paid Adjustments (Admin forced)
      if (dto.amountPaid !== undefined) {
        charge.amountPaid = dto.amountPaid;
      }

      // 4. Final Status Calculation
      const amountPaid = Number(charge.amountPaid || 0);
      const totalAmount = Number(charge.amount || 0);

      if (amountPaid >= totalAmount) {
        charge.status = ChargeStatus.PAID;
        charge.paidAt = charge.paidAt || new Date();
      } else if (amountPaid > 0) {
        charge.status = ChargeStatus.PARTIALLY_PAID;
        charge.paidAt = null;
      } else {
        charge.status = ChargeStatus.PENDING;
        charge.paidAt = null;
      }

      const updatedCharge = await queryRunner.manager.save(ChargeEntity, charge);
      await queryRunner.commitTransaction();
      
      return this.findOne(updatedCharge.id);
    } catch (err) {
      if (queryRunner.isTransactionActive) {
        await queryRunner.rollbackTransaction();
      }
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  async remove(id: string): Promise<void> {
    const charge = await this.findOne(id);
    await this.chargesRepo.remove(charge);
  }

  // ─── Charge Presets CRUD ──────────────────────────────────────────────────

  async findAllPresets(clinicId: string) {
    return this.chargePresetsRepo.find({
      where: { clinicId, isActive: true },
      order: { name: 'ASC' },
    });
  }

  async createPreset(dto: any) {
    const preset = this.chargePresetsRepo.create(dto);
    return this.chargePresetsRepo.save(preset);
  }

  async updatePreset(id: string, dto: any) {
    const preset = await this.chargePresetsRepo.findOne({ where: { id } });
    if (!preset) throw new NotFoundException('Preset non trouvé');
    Object.assign(preset, dto);
    return this.chargePresetsRepo.save(preset);
  }

  async deletePreset(id: string) {
    const preset = await this.chargePresetsRepo.findOne({ where: { id } });
    if (!preset) throw new NotFoundException('Preset non trouvé');
    return this.chargePresetsRepo.save({ ...preset, isActive: false });
  }

  // ─── Dashboard Stats ──────────────────────────────────────────────────────

  async getDashboardStats(clinicId: string, branchId?: string) {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const monthStart = new Date(
      todayStart.getFullYear(),
      todayStart.getMonth(),
      1,
    );

    // 1. Calculate Revenue (Sum of ALL individual payments made today/this month)
    const paymentQuery = this.chargesRepo.manager
      .createQueryBuilder(ChargePaymentEntity, 'payment')
      .innerJoin('payment.charge', 'charge')
      .where('charge.clinicId = :clinicId', { clinicId });

    if (branchId) {
      paymentQuery.andWhere('charge.branchId = :branchId', { branchId });
    }

    const [todayRevenueStats, monthRevenueStats] = await Promise.all([
      paymentQuery
        .clone()
        .select('SUM(payment.amount)', 'total')
        .andWhere('payment.createdAt >= :today', { today: todayStart })
        .getRawOne(),
      paymentQuery
        .clone()
        .select('SUM(payment.amount)', 'total')
        .andWhere('payment.createdAt >= :month', { month: monthStart })
        .getRawOne(),
    ]);

    // 2. Calculate Pending Count (Number of charges with outstanding balances)
    const chargeQuery = this.chargesRepo
      .createQueryBuilder('charge')
      .where('charge.clinicId = :clinicId', { clinicId })
      .andWhere('charge.status IN (:...statuses)', {
        statuses: [ChargeStatus.PENDING, ChargeStatus.PARTIALLY_PAID],
      });

    if (branchId) {
      chargeQuery.andWhere('charge.branchId = :branchId', { branchId });
    }

    const pendingCount = await chargeQuery.getCount();

    return {
      todayRevenue: Number(todayRevenueStats?.total || 0),
      monthRevenue: Number(monthRevenueStats?.total || 0),
      pendingCharges: pendingCount,
    };
  }

  // ─── Revenue Report ───────────────────────────────────────────────────────

  async getRevenueReport(clinicId: string, dto: ReportQueryDto) {
    const query = this.chargesRepo
      .createQueryBuilder('charge')
      .select('SUM(charge.amountPaid)', 'totalPaid')
      .addSelect('SUM(charge.amount)', 'totalInvoiced')
      .addSelect('COUNT(charge.id)', 'count')
      .where('charge.clinicId = :clinicId', { clinicId });

    if (dto.fromDate && dto.toDate) {
      query.andWhere('charge.createdAt BETWEEN :from AND :to', {
        from: dto.fromDate,
        to: dto.toDate,
      });
    }

    const result = await query.getRawOne();
    return {
      totalRevenue: Number(result.totalPaid || 0),
      totalInvoiced: Number(result.totalInvoiced || 0),
      count: Number(result.count || 0),
    };
  }

  async getPatientSummary(patientId: string, clinicId: string) {
    const charges = await this.chargesRepo.find({
      where: { patientId, clinicId },
      relations: ['items'],
      order: { createdAt: 'DESC' },
    });

    const totalInvoiced = charges.reduce(
      (sum, c) => sum + Number(c.amount || 0),
      0,
    );
    const totalPaid = charges.reduce(
      (sum, c) => sum + Number(c.amountPaid || 0),
      0,
    );
    const balance = totalInvoiced - totalPaid;

    return {
      totalInvoiced,
      totalPaid,
      balance,
      charges,
    };
  }
}
