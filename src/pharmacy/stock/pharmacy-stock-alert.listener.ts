import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { NotificationChannel } from 'src/common/enum/all.enum';
import { PHARMACY_STOCK_ALERT_EVENT } from './stock-ledger.service';

interface StockAlertPayload {
  kind: 'low' | 'out';
  clinicId: string;
  productId: string;
  productName: string;
  quantity: number;
  minStock: number;
}

/**
 * Turns ledger stock alerts into notifications for the pharmacy owner and its
 * active pharmacists, using the existing `stock.*` notification pipeline.
 */
@Injectable()
export class PharmacyStockAlertListener {
  private readonly logger = new Logger(PharmacyStockAlertListener.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  @OnEvent(PHARMACY_STOCK_ALERT_EVENT, { async: true })
  async handle(event: StockAlertPayload) {
    try {
      const rows: Array<{ user_id: string }> = await this.dataSource.query(
        `SELECT co.user_id FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE c.id = $1
         UNION
         SELECT user_id FROM clinic_staff
          WHERE clinic_id = $1 AND status = 'ACTIVE' AND role = 'PHARMACIST'`,
        [event.clinicId],
      );
      const recipientIds = [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
      if (!recipientIds.length) return;

      const eventName = event.kind === 'out' ? 'stock.out' : 'stock.low';
      this.eventEmitter.emit(eventName, {
        eventName,
        clinicId: event.clinicId,
        recipientIds,
        channels: [NotificationChannel.IN_APP],
        context: {
          medicationName: event.productName,
          currentStock: event.quantity,
          threshold: event.minStock,
        },
        data: { productId: event.productId, link: `/Pharmacy/Stock?product=${event.productId}` },
      });
    } catch (err: any) {
      this.logger.error(`Stock alert failed for product ${event.productId}: ${err.message}`);
    }
  }
}
