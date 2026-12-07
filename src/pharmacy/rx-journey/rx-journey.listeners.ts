import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { DataSource, In } from 'typeorm';
import { NotificationChannel } from 'src/common/enum/all.enum';
import { MedicationReminderEntity, MedicationFrequency, MedicationSource } from 'src/medication_reminder/entity/medication-reminder.entity';
import { PrescriptionItemEntity } from 'src/prescription_item/entity/prescription_item.entity';
import { RxPromptEntity, RxPromptStatus } from './entity/rx-journey.entity';
import { parsePosology, treatmentDays } from './posology-parser';

export const RX_JOURNEY_EVENT = {
  REQUEST_NEW: 'rx_journey.request_new',
  REQUEST_ACCEPTED: 'rx_journey.request_accepted',
  REQUEST_REJECTED: 'rx_journey.request_rejected',
  REQUEST_READY: 'rx_journey.request_ready',
  REQUEST_EXPIRED: 'rx_journey.request_expired',
  REQUEST_CANCELLED: 'rx_journey.request_cancelled',
  REMINDERS_CREATED: 'rx_journey.reminders_created',
  OUT_FOR_DELIVERY: 'rx_journey.out_for_delivery',
  DELIVERED: 'rx_journey.delivered',
  DELIVERY_FAILED: 'rx_journey.delivery_failed',
} as const;

const COLORS = ['blue', 'emerald', 'amber', 'rose', 'violet'];

interface DispensedPayload {
  prescriptionId: string;
  patientId: string;
  context?: { pharmacyName?: string };
  data?: {
    dispenseId?: string;
    items?: Array<{ prescriptionItemId: string | null; productId: string; productName: string; qty: number }>;
  };
}

/**
 * Plan step 08 §1 and §5:
 *  - a finalized prescription for a patient with an account opens a "get your
 *    medications" prompt (shown again at login until the patient acts);
 *  - a dispense creates the medication reminders automatically.
 */
@Injectable()
export class RxJourneyListeners {
  private readonly logger = new Logger(RxJourneyListeners.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  @OnEvent('prescription.finalized', { async: true })
  async onFinalized(event: { prescriptionId?: string; patientId?: string }) {
    if (!event?.prescriptionId || !event.patientId) return;
    try {
      await this.dataSource
        .createQueryBuilder()
        .insert()
        .into(RxPromptEntity)
        .values({ prescriptionId: event.prescriptionId, userId: event.patientId, status: RxPromptStatus.PENDING })
        .orIgnore()
        .execute();
    } catch (err: any) {
      this.logger.error(`Rx prompt failed for ${event.prescriptionId}: ${err.message}`);
    }
  }

  @OnEvent('prescription.dispensed', { async: true })
  async onDispensed(event: DispensedPayload) {
    const userId = event?.patientId;
    const lines = (event?.data?.items ?? []).filter((l) => l.prescriptionItemId);
    if (!userId || !event.prescriptionId || !lines.length) return;
    try {
      const created = await this.createReminders(userId, event.prescriptionId, lines as Array<Required<(typeof lines)[number]>>);
      if (created.length) {
        this.eventEmitter.emit(RX_JOURNEY_EVENT.REMINDERS_CREATED, {
          eventName: RX_JOURNEY_EVENT.REMINDERS_CREATED,
          recipientIds: [userId],
          channels: [NotificationChannel.IN_APP],
          context: { count: created.length, pharmacyName: event.context?.pharmacyName ?? '' },
          data: { prescriptionId: event.prescriptionId, link: `/User/Medications?prescription=${event.prescriptionId}`, needsReview: created.some((r) => r.needsReview) },
        });
      }
    } catch (err: any) {
      this.logger.error(`Auto reminders failed for ${event.prescriptionId}: ${err.message}`);
    }
  }

  /** One reminder per dispensed prescription line; never twice for the same line. */
  async createReminders(
    userId: string,
    prescriptionId: string,
    lines: Array<{ prescriptionItemId: string; productName: string }>,
  ): Promise<MedicationReminderEntity[]> {
    const repo = this.dataSource.getRepository(MedicationReminderEntity);
    const itemIds = [...new Set(lines.map((l) => l.prescriptionItemId))];
    // The reminders belong to the prescription's patient (maybe a family member): keyed by
    // patient_id; the notification goes to the patient's own account, else to the caller.
    const [rx] = await this.dataSource.query(
      `SELECT p.patient_id, pt.user_id FROM prescription p LEFT JOIN patient pt ON pt.id = p.patient_id WHERE p.id = $1`,
      [prescriptionId],
    );
    const patientId: string | null = rx?.patient_id ?? null;
    userId = rx?.user_id ?? userId;
    // One reminder per prescription line, whoever started it
    const existing = new Set(
      (await repo.find({ where: { prescriptionItemId: In(itemIds) }, select: ['id', 'prescriptionItemId'] })).map((r) => r.prescriptionItemId),
    );
    const items = await this.dataSource.getRepository(PrescriptionItemEntity).find({ where: { id: In(itemIds), prescriptionId } });
    const today = new Date();
    const start = isoDate(today);
    const created: MedicationReminderEntity[] = [];
    let colorIndex = await repo.count({ where: { userId } });

    for (const item of items) {
      if (existing.has(item.id)) continue;
      const line = lines.find((l) => l.prescriptionItemId === item.id)!;
      const posology = parsePosology(item.frequency);
      const days = treatmentDays(item.durationDays, item.qsp);
      const end = days ? isoDate(new Date(today.getFullYear(), today.getMonth(), today.getDate() + days - 1)) : null;
      const prescribed = item.medicationName && item.medicationName !== line.productName ? `Prescrit : ${item.medicationName}` : null;
      const reminder = repo.create({
        userId,
        patientId,
        medicationName: line.productName.slice(0, 250),
        dosage: String(item.dosage ?? '').slice(0, 50) || '1',
        unit: String(item.unit ?? '').slice(0, 50) || 'comprimé',
        frequency: posology.frequency as MedicationFrequency,
        scheduleTimes: posology.times,
        startDate: start,
        endDate: end as any,
        instructions: (item.instructions ?? '').slice(0, 255) || (null as any),
        color: COLORS[colorIndex++ % COLORS.length]!,
        // "As needed" has no schedule: kept for the record, without alarms
        isActive: posology.frequency !== 'AS_NEEDED',
        source: MedicationSource.PRESCRIPTION,
        notes: [prescribed, item.frequency ? `Posologie : ${item.frequency}` : null].filter(Boolean).join('\n') || (null as any),
        prescriptionId,
        prescriptionItemId: item.id,
        needsReview: !posology.confident || !days,
      });
      try {
        created.push(await repo.save(reminder));
      } catch (err: any) {
        // Unique (userId, prescriptionItemId): another dispense of the same line won the race
        if (err?.code !== '23505') throw err;
      }
    }
    return created;
  }
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
