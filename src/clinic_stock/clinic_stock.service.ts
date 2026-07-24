import { Injectable, Logger } from '@nestjs/common';
import { ClinicStockEntity } from './entity/clinic_stock.entity';
import { CreateClinicStockDto } from './dto/create-clinic_stock.dto';
import { UpdateClinicStockDto } from './dto/update-clinic_stock.dto';
import { ClinicStockRepository } from './clinic_stock.repository';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { NotificationChannel, stock_status } from 'src/common/enum/all.enum';

@Injectable()
export class ClinicStockService {
  private readonly logger = new Logger(ClinicStockService.name);

  constructor(
    private readonly repository: ClinicStockRepository,
    private readonly eventEmitter: EventEmitter2,
  ) {}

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
    // Auto-recalculate status based on quantity vs threshold
    const existing = await this.repository.findOne(id);
    const newQty = dto.quantity ?? existing.quantity;
    const newThreshold = dto.threshold ?? existing.threshold;

    if (!dto.status) {
      if (newQty === 0) {
        dto.status = stock_status.OUT_OF_STOCK;
      } else if (newQty <= newThreshold) {
        dto.status = stock_status.LOW_STOCK;
      } else {
        dto.status = stock_status.IN_STOCK;
      }
    }

    const updated = await this.repository.update(id, dto);

    // Emit low-stock notification when quantity hits threshold
    if (updated.quantity <= updated.threshold) {
      try {
        const clinic = await this.repository.findClinicWithOwner(
          updated.clinicId,
        );
        const ownerUserId = (clinic as any)?.owner?.userId;

        if (ownerUserId) {
          this.eventEmitter.emit('stock.low', {
            eventName: 'stock.low',
            stockId: updated.id,
            clinicId: updated.clinicId,
            recipientIds: [ownerUserId],
            channels: [NotificationChannel.IN_APP],
            context: {
              medicationName: updated.itemName,
              currentStock: updated.quantity,
              threshold: updated.threshold,
              unit: updated.unit,
            },
            data: { stockId: updated.id },
          });
        }
      } catch (err) {
        this.logger.warn(
          `Failed to send low stock notification for supply ${id}: ${err.message}`,
        );
      }
    }

    return updated;
  }

  async remove(id: string): Promise<void> {
    return this.repository.remove(id);
  }
}
