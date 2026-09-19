import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ClinicMedicationStockEntity } from './entity/clinic_medication_stock.entity';
import { CreateClinicMedicationStockDto } from './dto/create-clinic_medication_stock.dto';
import { UpdateClinicMedicationStockDto } from './dto/update-clinic_medication_stock.dto';
import { CreateClinicStockMovementDto } from 'src/clinic_stock/dto/create-clinic_stock_movement.dto';
import { ClinicMedicationStockRepository } from './clinic_medication_stock.repository';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AuditActionType } from 'src/clinic_stock/entity/clinic_stock_audit.entity';
import {
  NotificationChannel,
  stock_item_type,
  stock_movement_type,
  stock_status,
} from 'src/common/enum/all.enum';

@Injectable()
export class ClinicMedicationStockService {
  private readonly logger = new Logger(ClinicMedicationStockService.name);

  constructor(
    private readonly repository: ClinicMedicationStockRepository,
    private readonly eventEmitter: EventEmitter2,
  ) {}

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

  async findHistory(id: string) {
    return this.repository.findMovementHistory(id);
  }

  async applyMovement(
    dto: CreateClinicStockMovementDto,
  ): Promise<ClinicMedicationStockEntity> {
    if (!dto.userId) {
      throw new BadRequestException('userId is required');
    }
    if (!dto.quantity || dto.quantity <= 0) {
      throw new BadRequestException('quantity must be greater than zero');
    }

    const existing = await this.repository.findOne(dto.itemId);
    const previousQuantity = existing.quantity;

    let nextQuantity = previousQuantity;
    switch (dto.type) {
      case stock_movement_type.RESTOCK:
        nextQuantity = previousQuantity + dto.quantity;
        break;
      case stock_movement_type.RETURN:
        nextQuantity = previousQuantity + dto.quantity;
        if (dto.parentMovementId) {
          const parent = await this.repository.findOneMovement(
            dto.parentMovementId,
          );
          if (parent) {
            const newReturnedQty =
              (parent.returnedQuantity || 0) + dto.quantity;
            const isFullyReturned = newReturnedQty >= parent.quantity;
            await this.repository.updateMovement(dto.parentMovementId, {
              returnedQuantity: newReturnedQty,
              isReturned: isFullyReturned,
              returnedAt: isFullyReturned ? new Date() : parent.returnedAt,
              returnedByUserId: isFullyReturned
                ? dto.userId
                : parent.returnedByUserId,
            });
          }
        }
        break;
      case stock_movement_type.WITHDRAW:
        if (previousQuantity < dto.quantity) {
          throw new BadRequestException('Insufficient stock quantity');
        }
        nextQuantity = previousQuantity - dto.quantity;
        break;
      case stock_movement_type.ADJUSTMENT:
        nextQuantity = dto.quantity;
        break;
      default:
        throw new BadRequestException('Unsupported stock movement type');
    }

    const status =
      nextQuantity === 0
        ? stock_status.OUT_OF_STOCK
        : nextQuantity <= (existing.threshold ?? 0)
          ? stock_status.LOW_STOCK
          : stock_status.IN_STOCK;

    const updated = await this.repository.update(existing.id, {
      quantity: nextQuantity,
      status,
    });

    await this.repository.createMovement({
      ...dto,
      itemType: stock_item_type.MEDICATION,
      clinicId: existing.clinicId,
      branchId: existing.branchId ?? undefined,
      previousQuantity,
      newQuantity: nextQuantity,
      needsReturn: dto.needsReturn ?? false,
      parentMovementId: dto.parentMovementId ?? null,
    } as any);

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
              medicationName:
                updated.customMedicationName ||
                updated.medication?.nom_de_marque ||
                updated.medication?.dci ||
                'Medication',
              currentStock: updated.quantity,
              threshold: updated.threshold,
              unit: updated.unit,
            },
            data: { stockId: updated.id },
          });
        }
      } catch (err) {
        this.logger.warn(
          `Failed to send low stock notification: ${(err as Error).message}`,
        );
      }
    }

    return updated;
  }

  async update(
    id: string,
    dto: UpdateClinicMedicationStockDto,
    userId?: string,
  ): Promise<ClinicMedicationStockEntity> {
    const existing = await this.repository.findOne(id);
    const updated = await this.repository.update(id, dto);

    if (userId) {
      const changes: Record<string, any> = {};
      for (const key of Object.keys(dto)) {
        if (
          dto[key as keyof UpdateClinicMedicationStockDto] !== undefined &&
          existing[key as keyof ClinicMedicationStockEntity] !==
            dto[key as keyof UpdateClinicMedicationStockDto]
        ) {
          changes[key] = {
            old: existing[key as keyof ClinicMedicationStockEntity],
            new: dto[key as keyof UpdateClinicMedicationStockDto],
          };
        }
      }

      if (Object.keys(changes).length > 0) {
        await this.repository.createAudit({
          clinicId: updated.clinicId,
          branchId: updated.branchId,
          itemType: 'MEDICATION' as any,
          itemId: updated.id,
          itemName:
            existing.customMedicationName ||
            existing.medication?.nom_de_marque ||
            existing.medication?.dci ||
            'Medication',
          action: AuditActionType.EDIT,
          userId,
          changes: changes,
        });
      }
    }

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
              medicationName:
                updated.customMedicationName ||
                updated.medication?.nom_de_marque ||
                updated.medication?.dci ||
                'Medication',
              currentStock: updated.quantity,
              threshold: updated.threshold,
              unit: updated.unit,
            },
            data: { stockId: updated.id },
          });
        }
      } catch (err) {
        this.logger.warn(
          `Failed to send low stock notification: ${(err as Error).message}`,
        );
      }
    }

    return updated;
  }

  async remove(id: string, userId?: string): Promise<void> {
    if (userId) {
      const existing = await this.repository.findOne(id);
      await this.repository.createAudit({
        clinicId: existing.clinicId,
        branchId: existing.branchId,
        itemType: 'MEDICATION' as any,
        itemId: existing.id,
        itemName:
          existing.customMedicationName ||
          existing.medication?.nom_de_marque ||
          existing.medication?.dci ||
          'Medication',
        action: AuditActionType.DELETE,
        userId,
        changes: { deletedAt: new Date() },
      });
    }
    return this.repository.remove(id);
  }
}
