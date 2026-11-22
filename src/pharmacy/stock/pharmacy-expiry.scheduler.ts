import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { NotificationChannel } from 'src/common/enum/all.enum';
import { StockLedgerService } from './stock-ledger.service';

/**
 * Daily (02:00, pg-boss `cron-pharmacy-expiry-scan`):
 *  1. marks lots past their expiry date as EXPIRED in every pharmacy;
 *  2. notifies owner + pharmacists when lots newly enter the expiry-alert
 *     window (expiry = today + expiryAlertDays), with the window's total.
 */
@Injectable()
export class PharmacyExpiryScheduler {
  private readonly logger = new Logger(PharmacyExpiryScheduler.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly ledger: StockLedgerService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  @OnEvent('cron.pharmacy.expiry-scan', { async: true })
  async run() {
    const clinics: Array<{ clinic_id: string; days: number }> = await this.dataSource.query(
      `SELECT DISTINCT l.clinic_id, COALESCE(s.expiry_alert_days, 90) AS days
         FROM pharmacy_lot l
         LEFT JOIN pharmacy_settings s ON s.clinic_id = l.clinic_id
        WHERE l.deleted_at IS NULL AND l.quantity > 0`,
    );

    for (const { clinic_id: clinicId, days } of clinics) {
      try {
        const expired = await this.ledger.transaction((tx) => this.ledger.expireLots(tx, clinicId));
        if (expired) this.logger.log(`Pharmacy ${clinicId}: ${expired} lot(s) marked expired`);
        await this.notifyExpiring(clinicId, Number(days));
      } catch (err: any) {
        this.logger.error(`Expiry scan failed for pharmacy ${clinicId}: ${err.message}`);
      }
    }
  }

  private async notifyExpiring(clinicId: string, days: number) {
    const [row] = await this.dataSource.query(
      `SELECT COUNT(*) FILTER (WHERE expiry_date = CURRENT_DATE + $2::int)::int AS entering,
              COUNT(*)::int AS in_window
         FROM pharmacy_lot
        WHERE clinic_id = $1 AND deleted_at IS NULL AND quantity > 0
          AND expiry_date >= CURRENT_DATE AND expiry_date <= CURRENT_DATE + $2::int`,
      [clinicId, days],
    );
    if (!Number(row?.entering)) return;

    const recipients: Array<{ user_id: string }> = await this.dataSource.query(
      `SELECT co.user_id FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE c.id = $1
       UNION
       SELECT user_id FROM clinic_staff WHERE clinic_id = $1 AND status = 'ACTIVE' AND role = 'PHARMACIST'`,
      [clinicId],
    );
    const recipientIds = [...new Set(recipients.map((r) => r.user_id).filter(Boolean))];
    if (!recipientIds.length) return;

    this.eventEmitter.emit('stock.expiring', {
      eventName: 'stock.expiring',
      clinicId,
      recipientIds,
      channels: [NotificationChannel.IN_APP],
      context: { count: Number(row.in_window), days, medicationName: 'expiry' },
      data: { route: 'Pharmacy-Stock', tab: 'expiring' },
    });
  }
}
