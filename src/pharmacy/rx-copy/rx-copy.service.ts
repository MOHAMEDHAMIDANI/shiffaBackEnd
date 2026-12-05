import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { PrescriptionItemEntity } from 'src/prescription_item/entity/prescription_item.entity';
import { ExternalPrescriptionItemEntity } from '../dispensing/entity/dispensing.entity';
import { PharmacyRxCopyEntity, RxCopyLine, RxCopyLineStatus } from './rx-copy.entity';

export interface RxCopySource {
  prescriptionId?: string | null;
  externalPrescriptionId?: string | null;
  patientId?: string | null;
  patientName?: string | null;
  prescriberName?: string | null;
  number?: string | null;
  prescriptionDate?: string | Date | null;
}

/**
 * The `lines` column goes through the encryption transformer, whose `from` already JSON-parses:
 * a loaded row holds the ARRAY, a row built in memory holds the JSON string. Accept both
 * (parsing the array again threw and turned every loaded copy into "no lines").
 */
const parseLines = (raw: unknown): RxCopyLine[] => {
  if (Array.isArray(raw)) return raw as RxCopyLine[];
  if (typeof raw !== 'string') return [];
  try {
    const v = JSON.parse(raw || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/**
 * The pharmacy's own copy of each prescription it worked on (PharmacyRxCopyEntity).
 * Rebuilt after every dispense from the prescription lines + every dispense of THIS pharmacy;
 * the pharmacist's notes and "refused" lines are kept across rebuilds.
 */
@Injectable()
export class PharmacyRxCopyService {
  constructor(private readonly dataSource: DataSource) {}

  /** Called inside the dispense transaction, after the dispense rows are written. */
  async sync(manager: EntityManager, clinicId: string, src: RxCopySource, userId?: string | null): Promise<void> {
    const isRx = !!src.prescriptionId;
    if (!isRx && !src.externalPrescriptionId) return;
    const repo = manager.getRepository(PharmacyRxCopyEntity);
    const where = isRx
      ? { clinicId, prescriptionId: src.prescriptionId! }
      : { clinicId, externalPrescriptionId: src.externalPrescriptionId! };
    const existing = await repo.findOne({ where });
    const previous = new Map(parseLines(existing?.lines).map((l) => [l.itemId, l]));

    // 1. Prescribed lines as they are now
    type Base = Omit<RxCopyLine, 'servedQty' | 'status' | 'products' | 'note'>;
    let base: Base[];
    if (isRx) {
      const items = await manager.getRepository(PrescriptionItemEntity).find({
        where: { prescriptionId: src.prescriptionId! },
        order: { sequenceNumber: 'ASC' } as any,
      });
      base = items.map((i) => ({
        itemId: i.id,
        name: i.medicationName || '—',
        dci: i.dci ?? null,
        dosage: i.dosage ?? null,
        form: i.medicationForm ?? (i.dosageForm as any) ?? null,
        frequency: i.frequency ?? null,
        durationDays: i.durationDays ?? null,
        prescribedQty: Number(i.quantity) || 1,
      }));
    } else {
      const items = await manager.getRepository(ExternalPrescriptionItemEntity).find({
        where: { externalPrescriptionId: src.externalPrescriptionId! },
        order: { position: 'ASC' } as any,
      });
      base = items.map((i) => ({
        itemId: i.id,
        name: i.name,
        dci: null,
        dosage: i.dosage ?? null,
        form: null,
        frequency: i.frequency ?? null,
        durationDays: i.durationDays ?? null,
        prescribedQty: Number(i.quantity) || 1,
      }));
    }

    // 2. What this pharmacy handed over, all dispenses
    const handed: Array<{
      item_id: string; product_id: string; product_name: string; qty: number;
      is_substitution: boolean; substitution_reason: string | null; number: string; created_at: Date;
    }> = await manager.query(
      `SELECT COALESCE(i.prescription_item_id, i.external_item_id) AS item_id, i.product_id, i.product_name, i.qty,
              i.is_substitution, i.substitution_reason, d.number, d.created_at
         FROM pharmacy_dispense_item i
         JOIN pharmacy_dispense d ON d.id = i.dispense_id
        WHERE d.clinic_id = $1 AND d.deleted_at IS NULL
          AND ${isRx ? 'd.prescription_id' : 'd.external_prescription_id'} = $2
        ORDER BY d.created_at ASC`,
      [clinicId, isRx ? src.prescriptionId : src.externalPrescriptionId],
    );
    const dispenseCount = new Set(handed.map((h) => h.number)).size;
    const lastAt = handed.length ? handed[handed.length - 1].created_at : null;

    const lines: RxCopyLine[] = base.map((b) => {
      const prev = previous.get(b.itemId);
      const products = handed
        .filter((h) => h.item_id === b.itemId)
        .map((h) => ({
          productId: h.product_id,
          name: h.product_name,
          qty: Number(h.qty) || 0,
          substitution: !!h.is_substitution,
          reason: h.substitution_reason,
          dispenseNumber: h.number,
          at: new Date(h.created_at).toISOString(),
        }));
      const servedQty = products.reduce((s, p) => s + p.qty, 0);
      let status: RxCopyLineStatus =
        servedQty <= 0 ? 'NOT_SERVED' : servedQty >= b.prescribedQty ? (products.some((p) => p.substitution) ? 'SUBSTITUTED' : 'SERVED') : 'PARTIAL';
      if (servedQty <= 0 && prev?.status === 'REFUSED') status = 'REFUSED';
      return { ...b, servedQty, status, products, note: prev?.note ?? null };
    });

    const status = this.statusOf(lines);
    const row = existing ?? repo.create({ clinicId, source: isRx ? 'RX' : 'EXTERNAL', createdById: userId ?? null });
    Object.assign(row, {
      prescriptionId: src.prescriptionId ?? null,
      externalPrescriptionId: src.externalPrescriptionId ?? null,
      patientId: src.patientId ?? row.patientId ?? null,
      patientName: (src.patientName ?? row.patientName ?? null)?.slice(0, 150) ?? null,
      prescriberName: (src.prescriberName ?? row.prescriberName ?? null)?.slice(0, 150) ?? null,
      prescriptionNumber: (src.number ?? row.prescriptionNumber ?? null)?.slice(0, 40) ?? null,
      prescriptionDate: src.prescriptionDate ? String(src.prescriptionDate).slice(0, 10) : row.prescriptionDate ?? null,
      lines: JSON.stringify(lines),
      status,
      dispenseCount,
      lastDispensedAt: lastAt,
      updatedById: userId ?? null,
    });
    await repo.save(row);
  }

  private statusOf(lines: RxCopyLine[]): 'OPEN' | 'PARTIAL' | 'COMPLETE' {
    if (!lines.length) return 'OPEN';
    const done = (l: RxCopyLine) => l.status === 'SERVED' || l.status === 'SUBSTITUTED' || l.status === 'REFUSED';
    if (lines.every(done)) return 'COMPLETE';
    if (lines.some((l) => l.servedQty > 0)) return 'PARTIAL';
    return 'OPEN';
  }

  // ── Reading / notes (pharmacy "Ordonnances" page) ─────────────────────────

  async list(clinicId: string, q: { status?: string; search?: string; page?: number; pageSize?: number }) {
    const page = Math.max(1, Number(q.page) || 1);
    const size = Math.min(100, Math.max(5, Number(q.pageSize) || 25));
    const qb = this.dataSource
      .getRepository(PharmacyRxCopyEntity)
      .createQueryBuilder('c')
      .where('c.clinicId = :clinicId', { clinicId })
      .orderBy('c.lastDispensedAt', 'DESC', 'NULLS LAST')
      .addOrderBy('c.createdAt', 'DESC')
      .skip((page - 1) * size)
      .take(size);
    if (q.status && ['OPEN', 'PARTIAL', 'COMPLETE'].includes(q.status)) qb.andWhere('c.status = :st', { st: q.status });
    if (q.search?.trim()) {
      const s = `%${q.search.trim()}%`;
      qb.andWhere('(c.patientName ILIKE :s OR c.prescriberName ILIKE :s OR c.prescriptionNumber ILIKE :s)', { s });
    }
    const [rows, total] = await qb.getManyAndCount();
    return {
      items: rows.map((r) => this.view(r, false)),
      total,
      page,
      pageSize: size,
    };
  }

  async get(clinicId: string, id: string) {
    const row = await this.dataSource.getRepository(PharmacyRxCopyEntity).findOne({ where: { id, clinicId } });
    if (!row) throw new NotFoundException('Prescription copy not found');
    return this.view(row, true);
  }

  /** Pharmacist's note on the prescription or on one line; a line may be closed as "refused". */
  async annotate(
    clinicId: string,
    id: string,
    userId: string,
    dto: { note?: string | null; itemId?: string; lineNote?: string | null; refused?: boolean },
  ) {
    const repo = this.dataSource.getRepository(PharmacyRxCopyEntity);
    const row = await repo.findOne({ where: { id, clinicId } });
    if (!row) throw new NotFoundException('Prescription copy not found');
    if (dto.note !== undefined) row.note = dto.note?.trim().slice(0, 2000) || null;
    if (dto.itemId) {
      const lines = parseLines(row.lines);
      const line = lines.find((l) => l.itemId === dto.itemId);
      if (!line) throw new BadRequestException('Unknown line');
      if (dto.lineNote !== undefined) line.note = dto.lineNote?.trim().slice(0, 500) || null;
      if (dto.refused !== undefined) {
        if (dto.refused && line.servedQty > 0) throw new BadRequestException('A line already served cannot be refused');
        line.status = dto.refused ? 'REFUSED' : 'NOT_SERVED';
      }
      row.lines = JSON.stringify(lines);
      row.status = this.statusOf(lines);
    }
    row.updatedById = userId;
    await repo.save(row);
    return this.view(row, true);
  }

  private view(r: PharmacyRxCopyEntity, withLines: boolean) {
    const lines = parseLines(r.lines);
    return {
      id: r.id,
      source: r.source,
      prescriptionId: r.prescriptionId,
      externalPrescriptionId: r.externalPrescriptionId,
      patientId: r.patientId,
      patientName: r.patientName,
      prescriberName: r.prescriberName,
      prescriptionNumber: r.prescriptionNumber,
      prescriptionDate: r.prescriptionDate,
      status: r.status,
      dispenseCount: r.dispenseCount,
      lastDispensedAt: r.lastDispensedAt,
      createdAt: r.createdAt,
      note: r.note,
      counts: {
        lines: lines.length,
        served: lines.filter((l) => l.status === 'SERVED' || l.status === 'SUBSTITUTED').length,
        partial: lines.filter((l) => l.status === 'PARTIAL').length,
        notServed: lines.filter((l) => l.status === 'NOT_SERVED' || l.status === 'REFUSED').length,
      },
      ...(withLines ? { lines } : {}),
    };
  }
}
