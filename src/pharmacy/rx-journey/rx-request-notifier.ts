import { Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { NotificationChannel } from 'src/common/enum/all.enum';
import { RxRequestEntity } from './entity/rx-journey.entity';
import { RX_JOURNEY_EVENT } from './rx-journey.listeners';

/** Owner + active pharmacists of a pharmacy (same audience as stock alerts). */
export async function pharmacyStaffRecipients(dataSource: DataSource, clinicId: string): Promise<string[]> {
  const rows: Array<{ user_id: string }> = await dataSource.query(
    `SELECT co.user_id FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE c.id = $1
     UNION
     SELECT user_id FROM clinic_staff
      WHERE clinic_id = $1 AND status = 'ACTIVE' AND role IN ('PHARMACIST', 'PHARMACY_TECHNICIAN')`,
    [clinicId],
  );
  return [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
}

type RxJourneyEvent = (typeof RX_JOURNEY_EVENT)[keyof typeof RX_JOURNEY_EVENT];

/** Emits the rx_journey.* notifications (rendered by NotificationListener). */
@Injectable()
export class RxRequestNotifier {
  constructor(
    private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async toPatient(event: RxJourneyEvent, req: RxRequestEntity, context: Record<string, unknown> = {}) {
    const [pharmacy] = await this.dataSource.query(`SELECT name FROM clinic WHERE id = $1`, [req.clinicId]);
    this.emit(event, [req.userId], req, { pharmacyName: pharmacy?.name ?? '', number: req.number, ...context }, `/User/MyPharmacyOrders?request=${req.id}`);
  }

  async toPharmacy(event: RxJourneyEvent, req: RxRequestEntity, context: Record<string, unknown> = {}) {
    const recipients = await pharmacyStaffRecipients(this.dataSource, req.clinicId);
    if (recipients.length) this.emit(event, recipients, req, { number: req.number, ...context }, '/Pharmacy/Dispensing?tab=requests');
  }

  private emit(event: RxJourneyEvent, recipientIds: string[], req: RxRequestEntity, context: Record<string, unknown>, link: string) {
    this.eventEmitter.emit(event, {
      eventName: event,
      recipientIds,
      channels: [NotificationChannel.IN_APP],
      context,
      data: { requestId: req.id, prescriptionId: req.prescriptionId, status: req.status, link },
    });
  }
}
