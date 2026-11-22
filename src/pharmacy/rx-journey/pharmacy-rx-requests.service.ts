import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, LessThan } from 'typeorm';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { PharmacyProductEntity } from '../products/entity/pharmacy-product.entity';
import { PharmacySettingsEntity } from '../settings/pharmacy-settings.entity';
import { LedgerTx, StockLedgerService } from '../stock/stock-ledger.service';
import { MovementSourceType } from '../stock/entity/pharmacy-stock-movement.entity';
import { DispensingService, doctorName, rxPatientName } from '../dispensing/dispensing.service';
import {
  FulfillmentMode,
  HOLDING_STATUSES,
  RxRequestEntity,
  RxRequestStatus,
} from './entity/rx-journey.entity';
import { AcceptRxRequestDto, RejectRxRequestDto, RxRequestListQueryDto, RxRequestStatusDto } from './dto/rx-journey.dto';
import { RxRequestNotifier } from './rx-request-notifier';
import { RX_JOURNEY_EVENT } from './rx-journey.listeners';

/** Allowed pharmacy-driven transitions (accept / reject / dispense have their own endpoints). */
const NEXT: Partial<Record<RxRequestStatus, RxRequestStatus[]>> = {
  [RxRequestStatus.ACCEPTED]: [RxRequestStatus.PREPARING, RxRequestStatus.READY],
  [RxRequestStatus.PREPARING]: [RxRequestStatus.READY],
  // Already dispensed (a delivery that came back): handed over at the counter
  [RxRequestStatus.READY]: [RxRequestStatus.PICKED_UP],
};
// OUT_FOR_DELIVERY / DELIVERED follow the delivery (DeliveriesService).

/** Pharmacy side of patient requests (plan step 08 §4). */
@Injectable()
export class PharmacyRxRequestsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly ledger: StockLedgerService,
    private readonly dispensing: DispensingService,
    private readonly notifier: RxRequestNotifier,
  ) {}

  async list(ctx: PharmacyContext, q: RxRequestListQueryDto) {
    const statuses = (q.status ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s): s is RxRequestStatus => (Object.values(RxRequestStatus) as string[]).includes(s));
    const page = q.page ?? 1;
    const [rows, total] = await this.dataSource.getRepository(RxRequestEntity).findAndCount({
      where: { clinicId: ctx.clinicId, ...(ctx.branchId ? { branchId: ctx.branchId } : {}), ...(statuses.length ? { status: In(statuses) } : {}) },
      order: { createdAt: 'DESC' },
      skip: (page - 1) * 30,
      take: 30,
    });
    const counts: Array<{ status: string; n: string }> = await this.dataSource.query(
      `SELECT status, COUNT(*) AS n FROM pharmacy_rx_request WHERE clinic_id = $1 AND status = ANY($2) GROUP BY status`,
      [ctx.clinicId, [RxRequestStatus.SENT, ...HOLDING_STATUSES, RxRequestStatus.OUT_FOR_DELIVERY]],
    );
    return {
      items: await Promise.all(rows.map((r) => this.view(ctx, r, false))),
      total,
      page,
      limit: 30,
      counts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])),
    };
  }

  async get(ctx: PharmacyContext, id: string) {
    return this.view(ctx, await this.load(ctx, id), true);
  }

  async byPickupCode(ctx: PharmacyContext, code: string) {
    const r = await this.dataSource.getRepository(RxRequestEntity).findOne({
      where: { clinicId: ctx.clinicId, pickupCode: code, status: In(HOLDING_STATUSES) },
      order: { createdAt: 'DESC' },
    });
    if (!r) throw new NotFoundException({ code: 'PICKUP_CODE_UNKNOWN', message: 'No order ready with this code' });
    return this.view(ctx, r, true);
  }

  /** Confirms products and quantities, reserves the stock and sends the quote to the patient. */
  async accept(ctx: PharmacyContext, id: string, dto: AcceptRxRequestDto) {
    const req = await this.ledger.transaction(async (tx) => {
      const r = await this.lock(tx, ctx, id);
      if (r.status !== RxRequestStatus.SENT) throw new BadRequestException({ code: 'BAD_STATUS', message: 'Only a new request can be accepted' });
      // Reserve in the branch the request was sent to
      tx.branchId = r.branchId ?? tx.branchId;
      for (const l of dto.lines) {
        if (!r.itemIds.includes(l.itemId)) throw new BadRequestException('A line is not part of this request');
      }
      const products = await tx.manager.find(PharmacyProductEntity, {
        where: { id: In([...new Set(dto.lines.map((l) => l.productId))]), clinicId: ctx.clinicId },
      });
      const byId = new Map(products.map((p) => [p.id, p]));
      if (byId.size !== new Set(dto.lines.map((l) => l.productId)).size) throw new BadRequestException('Unknown product');

      // Reserve line by line so each hold is linked to its prescription item
      const source = { type: MovementSourceType.RX_REQUEST, id: r.id, number: r.number };
      r.reservations = [];
      for (const l of dto.lines) {
        const held = await this.ledger.reserve(tx, { clinicId: ctx.clinicId, userId: ctx.userId, source, lines: [{ productId: l.productId, qty: l.qty }] });
        r.reservations.push(...held.map((h) => ({ itemId: l.itemId, productId: h.productId, lotId: h.lotId, qty: h.qty })));
      }
      r.quoteLines = dto.lines.map((l) => ({
        itemId: l.itemId,
        productId: l.productId,
        productName: byId.get(l.productId)!.name,
        qty: l.qty,
        unitPrice: Number(byId.get(l.productId)!.salePrice) || 0,
      }));
      const computed = r.quoteLines.reduce((s, l) => s + Math.round(l.unitPrice * 100) * l.qty, 0) / 100;
      r.quotedTotal = dto.quotedTotal ?? computed;
      r.estimatedReadyAt = dto.estimatedReadyAt ? new Date(dto.estimatedReadyAt) : null;
      r.pharmacyNote = dto.note?.trim() || r.pharmacyNote;
      r.expiresAt = null;
      this.push(r, RxRequestStatus.ACCEPTED, ctx.userId);
      return tx.manager.save(r);
    }, ctx.branchId);
    await this.notifier.toPatient(RX_JOURNEY_EVENT.REQUEST_ACCEPTED, req, { total: req.quotedTotal ?? '' });
    return this.view(ctx, req, true);
  }

  async reject(ctx: PharmacyContext, id: string, dto: RejectRxRequestDto) {
    const req = await this.ledger.transaction(async (tx) => {
      const r = await this.lock(tx, ctx, id);
      if (![RxRequestStatus.SENT, ...HOLDING_STATUSES].includes(r.status)) {
        throw new BadRequestException({ code: 'BAD_STATUS', message: 'This request can no longer be refused' });
      }
      await this.releaseHolds(tx, r, ctx.userId);
      r.rejectionReason = dto.reason;
      r.rejectionText = dto.text?.trim() || null;
      r.expiresAt = null;
      this.push(r, RxRequestStatus.REJECTED, ctx.userId, dto.text ?? null);
      return tx.manager.save(r);
    }, ctx.branchId);
    await this.notifier.toPatient(RX_JOURNEY_EVENT.REQUEST_REJECTED, req, { reason: req.rejectionReason });
    return this.view(ctx, req, true);
  }

  async setStatus(ctx: PharmacyContext, id: string, dto: RxRequestStatusDto) {
    const req = await this.ledger.transaction(async (tx) => {
      const r = await this.lock(tx, ctx, id);
      if (!NEXT[r.status]?.includes(dto.status)) throw new BadRequestException({ code: 'BAD_STATUS', message: `Cannot go from ${r.status} to ${dto.status}` });
      if (dto.status === RxRequestStatus.PICKED_UP && (!r.dispenseId || r.fulfillmentMode !== FulfillmentMode.PICKUP)) {
        throw new BadRequestException({ code: 'DISPENSE_FIRST', message: 'Dispense the order from the prescription screen' });
      }
      if (dto.status === RxRequestStatus.READY) {
        const settings = await tx.manager.findOne(PharmacySettingsEntity, { where: { clinicId: ctx.clinicId } });
        r.expiresAt = new Date(Date.now() + (settings?.reservationHoldHours ?? 48) * 3_600_000);
      }
      if (dto.note?.trim()) r.pharmacyNote = dto.note.trim();
      this.push(r, dto.status, ctx.userId, dto.note ?? null);
      return tx.manager.save(r);
    }, ctx.branchId);
    if (req.status === RxRequestStatus.READY) await this.notifier.toPatient(RX_JOURNEY_EVENT.REQUEST_READY, req, { mode: req.fulfillmentMode });
    return this.view(ctx, req, true);
  }

  // ── Scheduled expiry (RxRequestScheduler) ───────────────────────────────

  /** SENT past its answer time, or READY not collected within the hold time. */
  async expireDue(now = new Date()): Promise<number> {
    const due = await this.dataSource.getRepository(RxRequestEntity).find({
      where: { status: In([RxRequestStatus.SENT, RxRequestStatus.ACCEPTED, RxRequestStatus.PREPARING, RxRequestStatus.READY]), expiresAt: LessThan(now) },
      take: 200,
    });
    let n = 0;
    for (const d of due) {
      const req = await this.ledger.transaction(async (tx) => {
        const r = await tx.manager
          .getRepository(RxRequestEntity)
          .createQueryBuilder('r')
          .setLock('pessimistic_write')
          .where('r.id = :id', { id: d.id })
          .getOne();
        if (!r || !r.expiresAt || r.expiresAt > now || r.dispenseId) return null;
        if (![RxRequestStatus.SENT, ...HOLDING_STATUSES].includes(r.status)) return null;
        await this.releaseHolds(tx, r, null);
        r.expiresAt = null;
        this.push(r, RxRequestStatus.EXPIRED, null);
        return tx.manager.save(r);
      });
      if (req) {
        n++;
        await this.notifier.toPatient(RX_JOURNEY_EVENT.REQUEST_EXPIRED, req);
      }
    }
    return n;
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private async load(ctx: PharmacyContext, id: string) {
    const r = await this.dataSource.getRepository(RxRequestEntity).findOne({ where: { id, clinicId: ctx.clinicId } });
    if (!r) throw new NotFoundException('Request not found');
    return r;
  }

  private async lock(tx: LedgerTx, ctx: PharmacyContext, id: string) {
    const r = await tx.manager
      .getRepository(RxRequestEntity)
      .createQueryBuilder('r')
      .setLock('pessimistic_write')
      .where('r.id = :id AND r.clinicId = :clinicId', { id, clinicId: ctx.clinicId })
      .getOne();
    if (!r) throw new NotFoundException('Request not found');
    return r;
  }

  private async releaseHolds(tx: LedgerTx, r: RxRequestEntity, userId: string | null) {
    if (r.reservations.length) {
      await this.ledger.release(tx, {
        clinicId: r.clinicId,
        userId,
        source: { type: MovementSourceType.RX_REQUEST, id: r.id, number: r.number },
        holds: r.reservations,
      });
    }
    r.reservations = [];
  }

  private push(r: RxRequestEntity, status: RxRequestStatus, userId: string | null, note: string | null = null) {
    r.status = status;
    r.statusHistory = [...(r.statusHistory ?? []), { status, at: new Date().toISOString(), byUserId: userId, note }];
  }

  /** Request card; `detailed` adds the local stock matches for each line (accept screen). */
  private async view(ctx: PharmacyContext, r: RxRequestEntity, detailed: boolean) {
    const rx = await this.dataSource.getRepository(PrescriptionEntity).findOne({
      where: { id: r.prescriptionId },
      relations: { items: true, doctor: { user: true }, patient: { user: true } },
    });
    const items = (rx?.items ?? [])
      .filter((i) => r.itemIds.includes(i.id))
      .sort((a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0));
    const matches = detailed
      ? await this.dispensing.matchProducts(ctx.clinicId, items.map((i) => ({ medicationId: i.medicationId, dci: i.dci, name: i.medicationName })))
      : [];
    const holding = HOLDING_STATUSES.includes(r.status);
    return {
      id: r.id,
      number: r.number,
      status: r.status,
      fulfillmentMode: r.fulfillmentMode,
      deliveryAddress: r.deliveryAddress,
      deliveryFee: r.deliveryFee,
      distanceKm: r.distanceKm,
      prescriptionId: r.prescriptionId,
      prescriptionNumber: rx?.prescriptionNumber ?? null,
      prescriberName: rx ? doctorName(rx) : null,
      patientName: rx ? rxPatientName(rx) : null,
      patientNote: r.patientNote,
      pharmacyNote: r.pharmacyNote,
      items: items.map((i, idx) => ({
        itemId: i.id,
        name: i.medicationName,
        dci: i.dci ?? null,
        dosage: i.dosage ?? null,
        frequency: i.frequency ?? null,
        quantity: Math.max(0, (i.quantity ?? 1) - (i.dispensedQty ?? 0)),
        isGenericAllowed: i.isGenericAllowed !== false,
        matches: matches[idx] ?? [],
      })),
      quoteLines: r.quoteLines,
      quotedTotal: r.quotedTotal,
      estimatedReadyAt: r.estimatedReadyAt,
      reservations: holding ? r.reservations : [],
      rejectionReason: r.rejectionReason,
      rejectionText: r.rejectionText,
      statusHistory: r.statusHistory,
      expiresAt: r.expiresAt,
      dispenseId: r.dispenseId,
      createdAt: r.createdAt,
    };
  }
}
