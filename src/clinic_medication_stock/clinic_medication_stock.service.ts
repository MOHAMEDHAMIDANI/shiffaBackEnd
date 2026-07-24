import { Injectable, Logger } from '@nestjs/common';
import { ClinicMedicationStockEntity } from './entity/clinic_medication_stock.entity';
import { CreateClinicMedicationStockDto } from './dto/create-clinic_medication_stock.dto';
import { UpdateClinicMedicationStockDto } from './dto/update-clinic_medication_stock.dto';
import { ClinicMedicationStockRepository } from './clinic_medication_stock.repository';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { NotificationChannel } from 'src/common/enum/all.enum';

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

  async update(
    id: string,
    dto: UpdateClinicMedicationStockDto,
  ): Promise<ClinicMedicationStockEntity> {
    const updated = await this.repository.update(id, dto);

    // Check for low stock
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
          `Failed to send low stock notification: ${err.message}`,
        );
      }
    }

    return updated;
  }

  async remove(id: string): Promise<void> {
    return this.repository.remove(id);
  }
}
