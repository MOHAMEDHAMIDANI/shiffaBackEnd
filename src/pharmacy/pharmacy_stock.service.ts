import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PharmacyMedicationStockEntity } from './entity/pharmacy_medication_stock.entity';
import { stock_status } from 'src/common/enum/all.enum';

@Injectable()
export class PharmacyStockService {
  private readonly logger = new Logger(PharmacyStockService.name);

  constructor(
    @InjectRepository(PharmacyMedicationStockEntity)
    private readonly stockRepo: Repository<PharmacyMedicationStockEntity>,
  ) {}

  async addStock(
    pharmacyId: string,
    branchId: string,
    data: Partial<PharmacyMedicationStockEntity>,
  ): Promise<PharmacyMedicationStockEntity> {
    if (data.expiryDate === ('' as any)) data.expiryDate = null;

    // Check if medication already exists in this branch's stock
    // We check for the same medicationId (catalog) or the same custom name (manual)
    // AND same expiry date (to separate batches)
    const existing = await this.stockRepo.findOne({
      where: {
        branchId,
        medicationId: data.medicationId || undefined,
        customMedicationName: data.medicationId
          ? undefined
          : data.customMedicationName,
        expiryDate: data.expiryDate || undefined,
        status: stock_status.IN_STOCK,
      },
    });

    if (existing) {
      existing.quantity += data.quantity || 0;
      // Update other fields if they were provided (like price)
      if (data.sellingPrice) existing.sellingPrice = data.sellingPrice;
      return this.stockRepo.save(existing);
    }

    const stock = this.stockRepo.create({ ...data, pharmacyId, branchId });
    return this.stockRepo.save(stock);
  }

  async getStockByBranch(
    branchId: string,
  ): Promise<PharmacyMedicationStockEntity[]> {
    return this.stockRepo.find({
      where: { branchId },
      relations: ['medication'],
      order: { createdAt: 'DESC' },
    });
  }

  async getStockByPharmacy(
    pharmacyId: string,
  ): Promise<PharmacyMedicationStockEntity[]> {
    return this.stockRepo.find({
      where: { pharmacyId },
      relations: ['medication'],
      order: { createdAt: 'DESC' },
    });
  }

  async findByBranchAndMedicationId(
    branchId: string,
    medicationId: string,
  ): Promise<PharmacyMedicationStockEntity | null> {
    return this.stockRepo.findOne({
      where: { branchId, medicationId, status: stock_status.IN_STOCK },
      order: { expiryDate: 'ASC' },
    });
  }

  async findByBranchAndMedicationName(
    branchId: string,
    medicationName: string,
  ): Promise<PharmacyMedicationStockEntity | null> {
    return this.stockRepo
      .createQueryBuilder('stock')
      .leftJoinAndSelect('stock.medication', 'medication')
      .where('stock.branch_id = :branchId', { branchId })
      .andWhere('stock.status = :status', { status: stock_status.IN_STOCK })
      .andWhere(
        '(stock.custom_medication_name ILIKE :name OR medication.nom_de_marque ILIKE :name OR medication.dci ILIKE :name)',
        { name: `%${medicationName}%` },
      )
      .orderBy('stock.expiryDate', 'ASC')
      .getOne();
  }

  async deductStock(
    stockId: string,
    quantityToDeduct: number,
  ): Promise<PharmacyMedicationStockEntity> {
    const stock = await this.stockRepo.findOne({ where: { id: stockId } });
    if (!stock) {
      throw new NotFoundException(`Stock entry ${stockId} not found`);
    }

    if (stock.quantity < quantityToDeduct) {
      throw new BadRequestException(
        `Insufficient stock. Requested: ${quantityToDeduct}, Available: ${stock.quantity}`,
      );
    }

    stock.quantity -= quantityToDeduct;

    if (stock.quantity === 0) {
      stock.status = stock_status.OUT_OF_STOCK;
    } else if (stock.quantity <= stock.threshold) {
      stock.status = stock_status.LOW_STOCK;
    } else {
      stock.status = stock_status.IN_STOCK;
    }

    return this.stockRepo.save(stock);
  }

  async updateStock(
    id: string,
    data: Partial<PharmacyMedicationStockEntity>,
  ): Promise<PharmacyMedicationStockEntity> {
    const stock = await this.stockRepo.findOne({ where: { id } });
    if (!stock) throw new NotFoundException(`Stock entry ${id} not found`);

    if (data.expiryDate === ('' as any)) data.expiryDate = null;
    Object.assign(stock, data);
    return this.stockRepo.save(stock);
  }

  async deleteStock(id: string): Promise<void> {
    await this.stockRepo.delete(id);
  }

  async countLowStock(branchId: string): Promise<number> {
    return this.stockRepo.count({
      where: [
        { branchId, status: stock_status.LOW_STOCK },
        { branchId, status: stock_status.OUT_OF_STOCK },
      ],
    });
  }

  async getLowStockItems(
    branchId: string,
  ): Promise<PharmacyMedicationStockEntity[]> {
    return this.stockRepo.find({
      where: [
        { branchId, status: stock_status.LOW_STOCK },
        { branchId, status: stock_status.OUT_OF_STOCK },
      ],
      relations: ['medication'],
      take: 5,
    });
  }
}
