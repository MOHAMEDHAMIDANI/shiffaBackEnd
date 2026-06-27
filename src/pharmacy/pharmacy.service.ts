import {
  Injectable,
  NotFoundException,
  Logger,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, ILike, MoreThanOrEqual } from 'typeorm';
import { PharmacyEntity } from './entity/pharmacy.entity';
import { PharmacyBranchEntity } from './entity/pharmacy_branch.entity';
import { PharmacyMedicationStockEntity } from './entity/pharmacy_medication_stock.entity';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { PrescriptionItemEntity } from 'src/prescription_item/entity/prescription_item.entity';
import { PharmacyStockService } from './pharmacy_stock.service';

@Injectable()
export class PharmacyService {
  private readonly logger = new Logger(PharmacyService.name);

  constructor(
    @InjectRepository(PharmacyEntity)
    private readonly pharmacyRepo: Repository<PharmacyEntity>,
    @InjectRepository(PharmacyBranchEntity)
    private readonly branchRepo: Repository<PharmacyBranchEntity>,
    @InjectRepository(PrescriptionEntity)
    private readonly prescriptionRepo: Repository<PrescriptionEntity>,
    @InjectRepository(PrescriptionItemEntity)
    private readonly prescriptionItemRepo: Repository<PrescriptionItemEntity>,
    private readonly stockService: PharmacyStockService,
  ) {}

  async create(ownerId: string, data: any): Promise<PharmacyEntity> {
    const { firstBranch, ...pharmacyData } = data;
    const pharmacy = this.pharmacyRepo.create({
      ...pharmacyData,
      ownerId,
    } as Partial<PharmacyEntity>);
    const savedPharmacy = await this.pharmacyRepo.save(pharmacy);

    if (firstBranch) {
      await this.createBranch(savedPharmacy.id, {
        ...firstBranch,
        isMainBranch: true,
      });
    }

    return this.findById(savedPharmacy.id);
  }

  async findById(id: string): Promise<PharmacyEntity> {
    const pharmacy = await this.pharmacyRepo.findOne({
      where: { id },
      relations: ['owner', 'branches'],
    });
    if (!pharmacy) throw new NotFoundException(`Pharmacy ${id} not found`);
    return pharmacy;
  }

  async findByOwner(ownerId: string): Promise<PharmacyEntity[]> {
    return this.pharmacyRepo.find({
      where: { ownerId, isActive: true },
      relations: ['branches'],
    });
  }

  async createBranch(
    pharmacyId: string,
    data: any,
  ): Promise<PharmacyBranchEntity> {
    const branch = this.branchRepo.create({ ...data, pharmacyId });
    return this.branchRepo.save(
      branch,
    ) as unknown as Promise<PharmacyBranchEntity>;
  }

  async updateBranch(
    branchId: string,
    data: any,
  ): Promise<PharmacyBranchEntity> {
    await this.branchRepo.update(branchId, data);
    return this.branchRepo.findOne({ where: { id: branchId } });
  }

  async removeBranch(branchId: string): Promise<void> {
    await this.branchRepo.softDelete(branchId);
  }

  async findAllBranches(pharmacyId: string): Promise<PharmacyBranchEntity[]> {
    return this.branchRepo.find({ where: { pharmacyId, isActive: true } });
  }

  async findAllBranchInventory(branchId: string) {
    return this.stockService.getStockByBranch(branchId);
  }

  async addStock(pharmacyId: string, branchId: string, data: any) {
    return this.stockService.addStock(pharmacyId, branchId, data);
  }

  async updateStock(stockId: string, data: any) {
    return this.stockService.updateStock(stockId, data);
  }

  async deleteStock(stockId: string) {
    // We should add a deleteStock to PharmacyStockService or use repo directly
    // Let's assume we add it to the service
    return this.stockService.deleteStock(stockId);
  }

  async update(
    id: string,
    data: Partial<PharmacyEntity>,
  ): Promise<PharmacyEntity> {
    await this.findById(id);
    await this.pharmacyRepo.update(id, data);
    return this.findById(id);
  }

  async softDelete(id: string): Promise<void> {
    await this.findById(id);
    await this.pharmacyRepo.softDelete(id);
  }

  async search(
    query: string,
    latitude?: number,
    longitude?: number,
    radiusKm = 10,
    limit = 20,
  ): Promise<any[]> {
    const qb = this.branchRepo
      .createQueryBuilder('branch')
      .leftJoinAndSelect('branch.pharmacy', 'pharmacy')
      .where('branch.isActive = :active', { active: true })
      .andWhere('pharmacy.isActive = :pActive', { pActive: true });

    if (query) {
      qb.andWhere(
        '(pharmacy.name ILIKE :q OR branch.address ILIKE :q OR branch.wilaya ILIKE :q)',
        { q: `%${query}%` },
      );
    }

    if (latitude !== undefined && longitude !== undefined) {
      const distanceSql = `(6371 * acos(cos(radians(${latitude})) * cos(radians(branch.latitude)) * cos(radians(branch.longitude) - radians(${longitude})) + sin(radians(${latitude})) * sin(radians(branch.latitude))))`;
      qb.andWhere(`${distanceSql} <= :radius`, { radius: radiusKm });
      qb.addSelect(distanceSql, 'distance');
      qb.orderBy('distance', 'ASC');
    }

    const { entities } = await qb.take(limit).getRawAndEntities();
    return entities;
  }

  async findAll(
    page = 1,
    limit = 20,
  ): Promise<{ data: PharmacyEntity[]; total: number }> {
    const [data, total] = await this.pharmacyRepo.findAndCount({
      where: { isActive: true },
      take: limit,
      skip: (page - 1) * limit,
      order: { createdAt: 'DESC' },
    });
    return { data, total };
  }

  async getStats(branchId: string) {
    const lowStockCount = await this.stockService.countLowStock(branchId);
    const lowStockItems = await this.stockService.getLowStockItems(branchId);

    // Get prescriptions filled today
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const prescriptionsFilledToday = await this.prescriptionRepo.count({
      where: {
        dispensedAt: MoreThanOrEqual(startOfToday),
        // Ideally we filter by branch, but we don't have branchId in Prescription yet.
        // For now, we'll return global stats for prescriptions dispensed today.
        isDispensed: true,
      },
    });

    // Recent activity (last 5 dispensed prescriptions)
    const recentActivity = await this.prescriptionRepo.find({
      where: { isDispensed: true },
      relations: ['user', 'items'],
      order: { dispensedAt: 'DESC' },
      take: 5,
    });

    // Count distinct patients dispensed today
    const patientsCount = await this.prescriptionRepo
      .createQueryBuilder('prescription')
      .select('COUNT(DISTINCT prescription.user_id)', 'count')
      .where('prescription.dispensedAt >= :today', { today: startOfToday })
      .getRawOne();

    return {
      prescriptionsFilledToday,
      lowStockCount,
      lowStockItems,
      recentActivity,
      revenueToday: 0, // Still placeholder until we have a better way to track revenue per dispensation
      patientsCount: parseInt(patientsCount?.count || '0'),
    };
  }
}
