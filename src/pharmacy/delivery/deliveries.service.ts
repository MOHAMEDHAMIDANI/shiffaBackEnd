import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { randomInt } from 'crypto';
import { DataSource, EntityManager, In } from 'typeorm';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { PharmacySequenceService } from '../sequence/pharmacy-sequence.service';
import { PharmacyDocType } from '../sequence/pharmacy-sequence.entity';
import { CashService } from '../cash/cash.service';
import { CashMethod, CashMovementType } from '../cash/entity/cash.entity';
import { FulfillmentMode, RxRequestEntity, RxRequestStatus } from '../rx-journey/entity/rx-journey.entity';
import { RxRequestNotifier } from '../rx-journey/rx-request-notifier';
import { RX_JOURNEY_EVENT } from '../rx-journey/rx-journey.listeners';
import { DELIVERY_PROVIDERS, DeliveryProvider } from './delivery-provider';
import { DeliveryFailureReason, DeliveryStatus, STATUS_TIMESTAMP, canTransition, checkOtpAttempt } from './delivery-state';
import { DeliveryPaymentMode, DeliveryProviderCode, PharmacyDeliveryEntity } from './entity/pharmacy-delivery.entity';

const ACTIVE = [DeliveryStatus.PENDING_ASSIGNMENT, DeliveryStatus.ASSIGNED, DeliveryStatus.PICKED_UP, DeliveryStatus.EN_ROUTE, DeliveryStatus.FAILED];

/** Home delivery of dispensed patient requests (plan step 09). */
@Injectable()
export class DeliveriesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly sequences: PharmacySequenceService,
    private readonly cash: CashService,
    private readonly notifier: RxRequestNotifier,
    @Inject(DELIVERY_PROVIDERS) private readonly providers: DeliveryProvider[],
  ) {}

  private provider(code: DeliveryProviderCode): DeliveryProvider {
    const p = this.providers.find((x) => x.code === code);
    if (!p) throw new BadRequestException(`Delivery provider ${code} is not available`);
    return p;
  }

  /** Called inside the dispense transaction of a DELIVERY request. */
  async createInTx(manager: EntityManager, ctx: PharmacyContext, request: RxRequestEntity, saleId: string | null) {
    const existing = await manager.findOne(PharmacyDeliveryEntity, { where: { requestId: request.id, status: In(ACTIVE) } });
    if (existing) return existing;
    const addr = (request.deliveryAddress ?? {}) as Record<string, any>;
    const [branch] = await manager.query(
      `SELECT id, address, latitude, longitude FROM clinic_branch WHERE clinic_id = $1 AND "isActive" ORDER BY "isMainBranch" DESC LIMIT 1`,
      [ctx.clinicId],
    );
    const pickup = branch?.latitude != null ? { lat: Number(branch.latitude), lng: Number(branch.longitude) } : null;
    const dropoff = addr.lat != null && addr.lng != null ? { lat: Number(addr.lat), lng: Number(addr.lng) } : null;
    const provider = this.provider(DeliveryProviderCode.INTERNAL);
    const quote = await provider.quote({ pickup, dropoff, baseFee: Number(request.deliveryFee ?? 0) });
    const otp = String(randomInt(0, 10_000)).padStart(4, '0');
    const cod = quote.fee > 0;
    return manager.save(
      manager.create(PharmacyDeliveryEntity, {
        number: await this.sequences.next(manager, ctx.clinicId, PharmacyDocType.DLV),
        clinicId: ctx.clinicId,
        branchId: branch?.id ?? null,
        requestId: request.id,
        saleId,
        patientUserId: request.userId,
        provider: provider.code,
        pickupAddress: branch?.address ?? null,
        pickupLat: pickup?.lat ?? null,
        pickupLng: pickup?.lng ?? null,
        dropoffAddressId: request.addressId,
        dropoffAddress: [addr.addressLine, addr.commune, addr.wilaya].filter(Boolean).join(', ').slice(0, 255) || '—',
        dropoffLat: dropoff?.lat ?? null,
        dropoffLng: dropoff?.lng ?? null,
        dropoffPhone: addr.phone ?? null,
        dropoffInstructions: addr.instructions ?? null,
        distanceKm: request.distanceKm,
        fee: quote.fee,
        paymentMode: cod ? DeliveryPaymentMode.CASH_ON_DELIVERY : DeliveryPaymentMode.PREPAID,
        amountToCollect: cod ? quote.fee : 0,
        status: DeliveryStatus.PENDING_ASSIGNMENT,
        otpHash: await bcrypt.hash(otp, 10),
        otpCode: otp,
        createdById: ctx.userId,
      }),
    );
  }

  async list(ctx: PharmacyContext, status?: string) {
    const statuses = (status ?? '')
      .split(',')
      .filter((s): s is DeliveryStatus => (Object.values(DeliveryStatus) as string[]).includes(s));
    const rows = await this.dataSource.getRepository(PharmacyDeliveryEntity).find({
      where: { clinicId: ctx.clinicId, ...(statuses.length ? { status: In(statuses) } : { status: In(ACTIVE) }) },
      order: { createdAt: 'DESC' },
      take: 100,
    });
    const requests = rows.length
      ? await this.dataSource.getRepository(RxRequestEntity).find({ where: { id: In(rows.map((r) => r.requestId).filter(Boolean) as string[]) } })
      : [];
    return rows.map((d) => {
      const r = requests.find((x) => x.id === d.requestId);
      return { ...d, requestNumber: r?.number ?? null, quotedTotal: r?.quotedTotal ?? null };
    });
  }

  async assign(ctx: PharmacyContext, id: string, courierName: string, courierPhone?: string) {
    return this.transition(ctx, id, DeliveryStatus.ASSIGNED, (d) => {
      d.courierName = courierName.trim();
      d.courierPhone = courierPhone?.trim() || null;
    });
  }

  async setStatus(ctx: PharmacyContext, id: string, status: DeliveryStatus, failureReason?: DeliveryFailureReason, note?: string) {
    if (![DeliveryStatus.PICKED_UP, DeliveryStatus.EN_ROUTE, DeliveryStatus.FAILED, DeliveryStatus.RETURNED].includes(status)) {
      throw new BadRequestException('Use assign, confirm or cancel for this status');
    }
    if (status === DeliveryStatus.FAILED && !failureReason) throw new BadRequestException('A failure reason is required');
    return this.transition(ctx, id, status, (d) => {
      if (status === DeliveryStatus.FAILED) {
        d.failureReason = failureReason!;
        d.failureNote = note?.trim() || null;
      }
    });
  }

  /** Handover: the patient gives the 4-digit code. After 5 wrong codes only the owner / a pharmacist can override (audited). */
  async confirm(ctx: PharmacyContext, id: string, otp?: string, overrideReason?: string) {
    const repo = this.dataSource.getRepository(PharmacyDeliveryEntity);
    const d = await repo
      .createQueryBuilder('d')
      .addSelect('d.otpHash')
      .where('d.id = :id AND d.clinicId = :clinicId', { id, clinicId: ctx.clinicId })
      .getOne();
    if (!d) throw new NotFoundException('Delivery not found');
    if (!canTransition(d.status, DeliveryStatus.DELIVERED)) throw new BadRequestException({ code: 'BAD_STATUS', message: 'The parcel has not left the pharmacy' });

    let overridden = false;
    if (overrideReason?.trim()) {
      if (!ctx.isOwner && ctx.role !== 'PHARMACIST') throw new ForbiddenException('Only a pharmacist can confirm without the code');
      overridden = true;
    } else {
      const matches = !!otp && /^\d{4}$/.test(otp) && (await bcrypt.compare(otp, d.otpHash));
      const check = checkOtpAttempt(d.otpAttempts, matches);
      if (!check.ok) {
        const fail = check as Extract<typeof check, { ok: false }>;
        if (fail.reason === 'WRONG') await repo.increment({ id: d.id }, 'otpAttempts', 1);
        throw new BadRequestException({ code: fail.reason === 'LOCKED' ? 'OTP_LOCKED' : 'OTP_WRONG', attemptsLeft: fail.attemptsLeft, message: 'Wrong delivery code' });
      }
    }
    return this.transition(
      ctx,
      id,
      DeliveryStatus.DELIVERED,
      (x) => {
        x.otpOverridden = overridden;
        if (overridden) x.failureNote = `Code non vérifié : ${overrideReason!.trim()}`.slice(0, 255);
      },
      async (manager, x) => {
        // COD: the courier hands the delivery fee over to the cashier who confirms
        if (x.paymentMode === DeliveryPaymentMode.CASH_ON_DELIVERY && Number(x.amountToCollect) > 0) {
          const session = await this.cash.findOpenSession(manager, ctx.clinicId, ctx.userId);
          if (!session) throw new BadRequestException({ code: 'CASH_SESSION_REQUIRED', message: 'Open your cash register to record the delivery fee' });
          await this.cash.recordMovement(manager, {
            clinicId: ctx.clinicId,
            sessionId: session.id,
            type: CashMovementType.CASH_IN,
            method: CashMethod.CASH,
            amount: Number(x.amountToCollect),
            userId: ctx.userId,
            label: `Livraison ${x.number}`,
            source: { type: 'DELIVERY', id: x.id, number: x.number },
          });
        }
      },
    );
  }

  async cancel(ctx: PharmacyContext, id: string) {
    return this.transition(ctx, id, DeliveryStatus.CANCELLED);
  }

  /** Patient view of the delivery of one of their requests (with the handover code). */
  async forPatient(userId: string, requestId: string) {
    const d = await this.dataSource
      .getRepository(PharmacyDeliveryEntity)
      .createQueryBuilder('d')
      .addSelect('d.otpCode')
      .where('d.requestId = :requestId AND d.patientUserId = :userId', { requestId, userId })
      .orderBy('d.createdAt', 'DESC')
      .getOne();
    if (!d) return null;
    const live = [DeliveryStatus.ASSIGNED, DeliveryStatus.PICKED_UP, DeliveryStatus.EN_ROUTE].includes(d.status);
    return {
      id: d.id,
      number: d.number,
      status: d.status,
      courierName: live ? d.courierName : null,
      courierPhone: live ? d.courierPhone : null,
      fee: d.fee,
      amountToCollect: d.amountToCollect,
      paymentMode: d.paymentMode,
      dropoffAddress: d.dropoffAddress,
      otpCode: live || d.status === DeliveryStatus.PENDING_ASSIGNMENT ? d.otpCode : null,
      failureReason: d.failureReason,
      assignedAt: d.assignedAt,
      pickedUpAt: d.pickedUpAt,
      deliveredAt: d.deliveredAt,
    };
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private async transition(
    ctx: PharmacyContext,
    id: string,
    to: DeliveryStatus,
    mutate?: (d: PharmacyDeliveryEntity) => void,
    inTx?: (manager: EntityManager, d: PharmacyDeliveryEntity) => Promise<void>,
  ) {
    const result = await this.dataSource.transaction(async (manager) => {
      const d = await manager
        .getRepository(PharmacyDeliveryEntity)
        .createQueryBuilder('d')
        .setLock('pessimistic_write')
        .where('d.id = :id AND d.clinicId = :clinicId', { id, clinicId: ctx.clinicId })
        .getOne();
      if (!d) throw new NotFoundException('Delivery not found');
      if (!canTransition(d.status, to)) throw new BadRequestException({ code: 'BAD_STATUS', message: `Cannot go from ${d.status} to ${to}` });
      mutate?.(d);
      d.status = to;
      const ts = STATUS_TIMESTAMP[to];
      if (ts) d[ts] = new Date();
      await inTx?.(manager, d);
      await manager.save(d);
      const request = d.requestId ? await this.syncRequest(manager, ctx, d) : null;
      return { delivery: d, request };
    });
    const { delivery, request } = result;
    if (to === DeliveryStatus.CANCELLED) await this.provider(delivery.provider).cancel(delivery);
    if (request) {
      if (to === DeliveryStatus.PICKED_UP) {
        await this.notifier.toPatient(RX_JOURNEY_EVENT.OUT_FOR_DELIVERY, request, { courierName: delivery.courierName ?? '' });
      }
      if (to === DeliveryStatus.DELIVERED) await this.notifier.toPatient(RX_JOURNEY_EVENT.DELIVERED, request);
      if (to === DeliveryStatus.FAILED) await this.notifier.toPatient(RX_JOURNEY_EVENT.DELIVERY_FAILED, request, { reason: delivery.failureReason ?? '' });
    }
    return delivery;
  }

  /** Mirrors the delivery on the patient request. A cancelled / returned parcel goes back to the counter for pickup. */
  private async syncRequest(manager: EntityManager, ctx: PharmacyContext, d: PharmacyDeliveryEntity): Promise<RxRequestEntity | null> {
    const r = await manager
      .getRepository(RxRequestEntity)
      .createQueryBuilder('r')
      .setLock('pessimistic_write')
      .where('r.id = :id', { id: d.requestId })
      .getOne();
    if (!r) return null;
    let next: RxRequestStatus | null = null;
    if ([DeliveryStatus.PICKED_UP, DeliveryStatus.EN_ROUTE].includes(d.status)) next = RxRequestStatus.OUT_FOR_DELIVERY;
    if (d.status === DeliveryStatus.DELIVERED) next = RxRequestStatus.DELIVERED;
    if (d.status === DeliveryStatus.CANCELLED || d.status === DeliveryStatus.RETURNED) {
      next = RxRequestStatus.READY;
      r.fulfillmentMode = FulfillmentMode.PICKUP;
    }
    if (next && next !== r.status) {
      r.status = next;
      r.statusHistory = [...r.statusHistory, { status: next, at: new Date().toISOString(), byUserId: ctx.userId, note: d.number }];
      await manager.save(r);
    }
    return r;
  }
}
