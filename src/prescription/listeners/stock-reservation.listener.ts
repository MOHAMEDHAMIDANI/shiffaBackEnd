import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ClinicMedicationStockRepository } from 'src/clinic_medication_stock/clinic_medication_stock.repository';

export interface PrescriptionCreatedEvent {
  prescriptionId: string;
  clinicId: string;
  items: Array<{
    medicationId?: string;
    medicationName: string;
    quantity: number;
  }>;
}

@Injectable()
export class StockReservationListener {
  private readonly logger = new Logger(StockReservationListener.name);

  constructor(
    private readonly stockRepository: ClinicMedicationStockRepository,
  ) {}

  /**
   * Immediately deducts stock upon doctor finalization.
   * No nurse validation wait — private clinic model.
   */
  @OnEvent('prescription.created')
  async handlePrescriptionCreated(event: PrescriptionCreatedEvent) {
    this.logger.log(
      `Stock deduction triggered for prescription ${event.prescriptionId} at clinic ${event.clinicId}`,
    );

    for (const item of event.items) {
      try {
        let stockEntry = null;

        if (item.medicationId) {
          stockEntry = await this.stockRepository.findByClinicAndMedicationId(
            event.clinicId,
            item.medicationId,
          );
        }

        if (!stockEntry) {
          stockEntry = await this.stockRepository.findByClinicAndMedicationName(
            event.clinicId,
            item.medicationName,
          );
        }

        if (stockEntry) {
          const currentQty = stockEntry.quantity;
          if (currentQty < item.quantity) {
            this.logger.warn(
              `⚠ Stock insuffisant: "${item.medicationName}" dans clinique ${event.clinicId}. ` +
                `Disponible: ${currentQty}, Demandé: ${item.quantity}. Déduction partielle effectuée.`,
            );
          }
          // Deduct immediately — private clinic model
          await this.stockRepository.deductStock(stockEntry.id, item.quantity);
          this.logger.log(
            `✓ Stock déduit: "${item.medicationName}" -${item.quantity} (restant: ${Math.max(0, currentQty - item.quantity)})`,
          );
        } else {
          this.logger.warn(
            `Aucun stock trouvé pour "${item.medicationName}" dans clinique ${event.clinicId}`,
          );
        }
      } catch (error) {
        this.logger.error(
          `Échec déduction stock pour "${item.medicationName}": ${error.message}`,
        );
      }
    }
  }
}
