import { AvailabilityService } from 'src/working_hours/availability.service';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomInt, randomUUID } from 'crypto';
import { OnEvent } from '@nestjs/event-emitter';
import { DataSource, In, Not } from 'typeorm';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { PrescriptionItemEntity } from 'src/prescription_item/entity/prescription_item.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { PharmacyMatchingService, MatchResult } from '../matching/pharmacy-matching.service';
import { MatchItem, haversineKm } from '../matching/matching-math';
import { PharmacySequenceService } from '../sequence/pharmacy-sequence.service';
import { PharmacyDocType } from '../sequence/pharmacy-sequence.entity';
import { PharmacySettingsEntity } from '../settings/pharmacy-settings.entity';
import { StockLedgerService } from '../stock/stock-ledger.service';
import { MovementSourceType } from '../stock/entity/pharmacy-stock-movement.entity';
import { blockReasonFor, doctorName } from '../dispensing/dispensing.service';
import {
  FulfillmentMode,
  HOLDING_STATUSES,
  OPEN_STATUSES,
  PatientAddressEntity,
  PatientFavoritePharmacyEntity,
  RxPromptEntity,
  RxPromptStatus,
  RxRequestEntity,
  RxRequestStatus,
} from './entity/rx-journey.entity';
import { AddressDto, CreateRxRequestDto, LocationDto, RxMatchDto, UpdateAddressDto } from './dto/rx-journey.dto';
import { RxRequestNotifier } from './rx-request-notifier';
import { RX_JOURNEY_EVENT, RxJourneyListeners } from './rx-journey.listeners';
import { DeliveriesService } from '../delivery/deliveries.service';

const MAX_ADDRESSES = 10;
const MAX_FAVOURITES = 20;

/** Patient side of the prescription journey (plan step 08 §6). Every query is scoped to the signed-in user. */
@Injectable()
export class PatientRxService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly matching: PharmacyMatchingService,
    private readonly sequences: PharmacySequenceService,
    private readonly ledger: StockLedgerService,
    private readonly notifier: RxRequestNotifier,
    private readonly deliveries: DeliveriesService,
    private readonly reminders: RxJourneyListeners,
    private readonly availability: AvailabilityService,
  ) {}

  // ── Reminders from prescriptions ───────────────────────────────────────

  /** SQL condition: the patient's prescriptions (by account or patient record) still valid today. */
  private readonly OWN_ACTIVE_RX = `(p.user_id = $1 OR pt.user_id = $1)
     AND p.status IN ('FINALIZED', 'ACTIVE', 'PARTIALLY_FILLED')
     AND (p."expiryDate" IS NULL OR p."expiryDate" >= CURRENT_DATE)`;

  /** Same, for a family member's patient record ($1 = patient id, checked by ActingPatientGuard). */
  private readonly MEMBER_ACTIVE_RX = `p.patient_id = $1
     AND p.status IN ('FINALIZED', 'ACTIVE', 'PARTIALLY_FILLED')
     AND (p."expiryDate" IS NULL OR p."expiryDate" >= CURRENT_DATE)`;

  /**
   * Prescriptions with lines that have no reminder yet. Reminders are created by
   * themselves when a Shiffa pharmacy dispenses; this covers medicines bought elsewhere.
   */
  async pendingReminderPrescriptions(userId: string, patientId?: string) {
    const rows: Array<{ id: string; number: string; date: string; doctorName: string | null; itemIds: string[] }> = await this.dataSource.query(
      `SELECT p.id, p."prescriptionNumber" AS number, p."prescriptionDate" AS date,
              NULLIF(TRIM(CONCAT(du."firstName", ' ', du."lastName")), '') AS "doctorName",
              array_agg(i.id) AS "itemIds"
         FROM prescription p
         LEFT JOIN patient pt ON pt.id = p.patient_id
         JOIN prescription_item i ON i.prescription_id = p.id
         LEFT JOIN medication_reminder r ON r."prescriptionItemId" = i.id
         LEFT JOIN doctor d ON d.id = p.doctor_id
         LEFT JOIN "user" du ON du.id = d.user_id
        WHERE ${patientId ? this.MEMBER_ACTIVE_RX : this.OWN_ACTIVE_RX} AND r.id IS NULL
        GROUP BY p.id, du."firstName", du."lastName"
        ORDER BY p."prescriptionDate" DESC
        LIMIT 20`,
      [patientId ?? userId],
    );
    if (!rows.length) return [];
    // Names are encrypted at rest: load the lines through the entity (decrypting transformer)
    const items = await this.dataSource
      .getRepository(PrescriptionItemEntity)
      .find({ where: { id: In(rows.flatMap((r) => r.itemIds)) }, order: { sequenceNumber: 'ASC' } as any });
    const byId = new Map(items.map((i) => [i.id, i]));
    return rows.map((r) => ({
      id: r.id,
      number: r.number,
      date: r.date,
      doctorName: r.doctorName,
      items: r.itemIds.map((id) => byId.get(id)).filter(Boolean).map((i: any) => ({ id: i.id, name: i.medicationName, frequency: i.frequency ?? null })),
    }));
  }

  /** Creates the reminders of one of the patient's prescriptions (same rules as after a dispense). */
  async startReminders(userId: string, prescriptionId: string, patientId?: string) {
    const [own] = await this.dataSource.query(
      `SELECT p.id FROM prescription p LEFT JOIN patient pt ON pt.id = p.patient_id
        WHERE ${patientId ? this.MEMBER_ACTIVE_RX : this.OWN_ACTIVE_RX} AND p.id = $2`,
      [patientId ?? userId, prescriptionId],
    );
    if (!own) throw new NotFoundException('Prescription not found');
    const items = await this.dataSource.getRepository(PrescriptionItemEntity).find({ where: { prescriptionId } });
    const created = await this.reminders.createReminders(
      userId,
      prescriptionId,
      items.map((i) => ({ prescriptionItemId: i.id, productName: i.medicationName || '—' })),
    );
    return { created: created.length, needsReview: created.some((r) => r.needsReview) };
  }

  // ── Prompts ────────────────────────────────────────────────────────────

  async prompts(userId: string) {
    const prompts = await this.dataSource.getRepository(RxPromptEntity).find({
      where: { userId, status: RxPromptStatus.PENDING },
      order: { createdAt: 'DESC' },
      take: 5,
    });
    const result = [];
    for (const p of prompts) {
      const rx = await this.loadOwnedRx(userId, p.prescriptionId).catch(() => null);
      if (!rx || blockReasonFor(rx, null) || !this.remainingItems(rx, await this.requestedItemIds(rx.id)).length) {
        await this.resolvePrompt(userId, p.prescriptionId, RxPromptStatus.DISMISSED);
        continue;
      }
      result.push({ id: p.id, createdAt: p.createdAt, prescription: this.rxSummary(rx) });
    }
    return result;
  }

  async dismissPrompt(userId: string, promptId: string) {
    const prompt = await this.dataSource.getRepository(RxPromptEntity).findOne({ where: { id: promptId, userId } });
    if (!prompt) throw new NotFoundException('Prompt not found');
    await this.resolvePrompt(userId, prompt.prescriptionId, RxPromptStatus.DISMISSED);
    return { ok: true };
  }

  // ── Matching ───────────────────────────────────────────────────────────

  async match(userId: string, dto: RxMatchDto): Promise<MatchResult & { prescription: ReturnType<PatientRxService['rxSummary']> }> {
    const rx = await this.loadOwnedRx(userId, dto.prescriptionId);
    const block = blockReasonFor(rx, null);
    if (block) throw new BadRequestException({ code: 'NOT_DISPENSABLE', message: block });
    const items = this.remainingItems(rx, await this.requestedItemIds(rx.id));
    if (!items.length) throw new BadRequestException({ code: 'NOTHING_LEFT', message: 'Everything is already dispensed or requested' });
    const origin = await this.resolveOrigin(userId, dto);
    const result = await this.matching.match(items, {
      origin,
      radiusKm: dto.radiusKm,
      userId,
      favouritesOnly: dto.tab === 'favourites',
      deliveryOnly: dto.mode === FulfillmentMode.DELIVERY,
      requestsOnly: true,
    });
    return { ...result, prescription: this.rxSummary(rx) };
  }

  // ── Requests ───────────────────────────────────────────────────────────

  async createRequests(userId: string, dto: CreateRxRequestDto) {
    const rx = await this.loadOwnedRx(userId, dto.prescriptionId);
    const block = blockReasonFor(rx, null);
    if (block) throw new BadRequestException({ code: 'NOT_DISPENSABLE', message: block });

    const remaining = new Map(this.remainingItems(rx).map((i) => [i.key, i]));
    const pharmacyIds = dto.selections.map((s) => s.pharmacyId);
    if (new Set(pharmacyIds).size !== pharmacyIds.length) throw new BadRequestException('Each pharmacy can appear once');
    const allItemIds = dto.selections.flatMap((s) => s.itemIds);
    if (new Set(allItemIds).size !== allItemIds.length) throw new BadRequestException('A medication can only be sent to one pharmacy');
    for (const id of allItemIds) {
      if (!remaining.has(id)) throw new BadRequestException({ code: 'ITEM_NOT_AVAILABLE', message: 'A medication is already dispensed or requested' });
    }

    let address: PatientAddressEntity | null = null;
    if (dto.fulfillmentMode === FulfillmentMode.DELIVERY) {
      if (!dto.addressId) throw new BadRequestException({ code: 'ADDRESS_REQUIRED', message: 'A delivery address is required' });
      address = await this.dataSource.getRepository(PatientAddressEntity).findOne({ where: { id: dto.addressId, userId } });
      if (!address) throw new NotFoundException('Address not found');
    }

    const settingsRows = await this.dataSource.getRepository(PharmacySettingsEntity).find({ where: { clinicId: In(pharmacyIds) } });
    const settings = new Map(settingsRows.map((s) => [s.clinicId, s]));
    const pharmacies: Array<{ id: string; lat: number | null; lng: number | null }> = await this.dataSource.query(
      `SELECT c.id,
              (SELECT b.latitude FROM clinic_branch b WHERE b.clinic_id = c.id AND b."isActive" ORDER BY b."isMainBranch" DESC LIMIT 1) AS lat,
              (SELECT b.longitude FROM clinic_branch b WHERE b.clinic_id = c.id AND b."isActive" ORDER BY b."isMainBranch" DESC LIMIT 1) AS lng
         FROM clinic c
        WHERE c.id = ANY($1::uuid[]) AND c.facility_type = 'PHARMACY' AND c."isActive"
          AND EXISTS (SELECT 1 FROM pharmacy_product p WHERE p.clinic_id = c.id AND p.deleted_at IS NULL)`,
      [pharmacyIds],
    );
    if (pharmacies.length !== pharmacyIds.length) throw new BadRequestException({ code: 'PHARMACY_UNAVAILABLE', message: 'This pharmacy does not take requests on Shiffa' });
    for (const id of pharmacyIds) {
      // a pharmacy on vacation / closed today receives nothing
      await this.availability.assertOpen({ clinicId: id });
      const s = settings.get(id);
      if (s && !s.acceptsRxRequests) throw new BadRequestException({ code: 'PHARMACY_UNAVAILABLE', message: 'This pharmacy does not take requests at the moment' });
      if (dto.fulfillmentMode === FulfillmentMode.DELIVERY && !s?.deliveryEnabled) {
        throw new BadRequestException({ code: 'NO_DELIVERY', message: 'This pharmacy does not deliver' });
      }
    }
    const origin = address?.lat != null && address.lng != null ? { lat: address.lat, lng: address.lng } : dto.lat != null && dto.lng != null ? { lat: dto.lat, lng: dto.lng } : null;

    // Branch that will serve each request (its stock is reserved on acceptance)
    const branchRows: Array<{ id: string; clinic_id: string; lat: number | null; lng: number | null; main: boolean }> = await this.dataSource.query(
      `SELECT id, clinic_id, latitude AS lat, longitude AS lng, "isMainBranch" AS main
         FROM clinic_branch WHERE clinic_id = ANY($1::uuid[]) AND "isActive" = true`,
      [pharmacyIds],
    );
    const servingBranch = (pharmacyId: string, wanted?: string) => {
      const own = branchRows.filter((b) => b.clinic_id === pharmacyId);
      const picked = wanted ? own.find((b) => b.id === wanted) : undefined;
      if (picked) return picked;
      if (origin) {
        const located = own.filter((b) => b.lat != null && b.lng != null);
        if (located.length) {
          return located.reduce((best, b) =>
            haversineKm(origin, { lat: Number(b.lat), lng: Number(b.lng) }) < haversineKm(origin, { lat: Number(best.lat), lng: Number(best.lng) }) ? b : best,
          );
        }
      }
      return own.find((b) => b.main) ?? own[0] ?? null;
    };

    const groupId = randomUUID();
    const created = await this.dataSource.transaction(async (manager) => {
      // Serialize concurrent sends for the same prescription
      await manager.query(`SELECT id FROM prescription WHERE id = $1 FOR UPDATE`, [rx.id]);
      const open = await manager.find(RxRequestEntity, { where: { prescriptionId: rx.id, status: In(OPEN_STATUSES) } });
      const taken = new Set(open.flatMap((r) => r.itemIds));
      if (allItemIds.some((id) => taken.has(id))) throw new ConflictException({ code: 'ALREADY_REQUESTED', message: 'A medication was already sent to a pharmacy' });

      const out: RxRequestEntity[] = [];
      for (const sel of dto.selections) {
        const s = settings.get(sel.pharmacyId);
        const ph = pharmacies.find((p) => p.id === sel.pharmacyId)!;
        const branch = servingBranch(sel.pharmacyId, sel.branchId);
        const at = branch && branch.lat != null && branch.lng != null ? { lat: Number(branch.lat), lng: Number(branch.lng) } : ph.lat != null && ph.lng != null ? { lat: Number(ph.lat), lng: Number(ph.lng) } : null;
        const distanceKm = origin && at ? Math.round(haversineKm(origin, at) * 100) / 100 : null;
        if (address && s && distanceKm !== null && distanceKm > Number(s.deliveryRadiusKm)) {
          throw new BadRequestException({ code: 'OUT_OF_DELIVERY_ZONE', message: 'The address is outside the delivery area' });
        }
        const now = new Date();
        out.push(
          await manager.save(
            manager.create(RxRequestEntity, {
              number: await this.sequences.next(manager, sel.pharmacyId, PharmacyDocType.REQ),
              clinicId: sel.pharmacyId,
              branchId: branch?.id ?? null,
              prescriptionId: rx.id,
              patientId: rx.patientId ?? null,
              userId,
              groupId,
              itemIds: sel.itemIds,
              fulfillmentMode: dto.fulfillmentMode,
              addressId: address?.id ?? null,
              deliveryAddress: address
                ? { label: address.label, addressLine: address.addressLine, wilaya: address.wilaya, commune: address.commune, lat: address.lat, lng: address.lng, phone: address.phone, instructions: address.instructions }
                : null,
              deliveryFee: address ? Number(s?.deliveryFee ?? 0) : null,
              status: RxRequestStatus.SENT,
              patientNote: dto.note?.trim() || null,
              pickupCode: String(randomInt(0, 1_000_000)).padStart(6, '0'),
              statusHistory: [{ status: RxRequestStatus.SENT, at: now.toISOString(), byUserId: userId }],
              reservations: [],
              quoteLines: [],
              expiresAt: new Date(now.getTime() + (s?.requestAutoExpireMinutes ?? 120) * 60_000),
              distanceKm,
            }),
          ),
        );
      }
      return out;
    });

    await this.resolvePrompt(userId, rx.id, RxPromptStatus.ACTED);
    for (const r of created) await this.notifier.toPharmacy(RX_JOURNEY_EVENT.REQUEST_NEW, r, { mode: r.fulfillmentMode });
    return Promise.all(created.map((r) => this.requestView(userId, r.id)));
  }

  async listRequests(userId: string) {
    const rows = await this.dataSource.getRepository(RxRequestEntity).find({ where: { userId }, order: { createdAt: 'DESC' }, take: 50 });
    return Promise.all(rows.map((r) => this.requestView(userId, r.id, r)));
  }

  async getRequest(userId: string, id: string) {
    return this.requestView(userId, id);
  }

  /** The patient can cancel until the order is ready. */
  async cancel(userId: string, id: string) {
    const req = await this.ledger.transaction(async (tx) => {
      const r = await tx.manager
        .getRepository(RxRequestEntity)
        .createQueryBuilder('r')
        .setLock('pessimistic_write')
        .where('r.id = :id AND r.userId = :userId', { id, userId })
        .getOne();
      if (!r) throw new NotFoundException('Request not found');
      if (![RxRequestStatus.SENT, RxRequestStatus.ACCEPTED, RxRequestStatus.PREPARING].includes(r.status)) {
        throw new BadRequestException({ code: 'CANNOT_CANCEL', message: 'This order can no longer be cancelled' });
      }
      if (HOLDING_STATUSES.includes(r.status) && r.reservations.length) {
        await this.ledger.release(tx, {
          clinicId: r.clinicId,
          userId,
          source: { type: MovementSourceType.RX_REQUEST, id: r.id, number: r.number },
          holds: r.reservations,
        });
      }
      r.reservations = [];
      r.status = RxRequestStatus.CANCELLED;
      r.expiresAt = null;
      r.statusHistory = [...r.statusHistory, { status: RxRequestStatus.CANCELLED, at: new Date().toISOString(), byUserId: userId }];
      return tx.manager.save(r);
    });
    await this.notifier.toPharmacy(RX_JOURNEY_EVENT.REQUEST_CANCELLED, req);
    return this.requestView(userId, req.id, req);
  }

  /**
   * A doctor revoked the prescription: its reminders stop and its open pharmacy
   * requests are cancelled (reserved stock released, pharmacy notified).
   */
  @OnEvent('prescription.revoked', { async: true })
  async onPrescriptionRevoked(event: { prescriptionId?: string; byUserId?: string | null }) {
    const prescriptionId = event?.prescriptionId;
    if (!prescriptionId) return;
    try {
      await this.dataSource.query(
        `UPDATE medication_reminder
            SET "isActive" = false,
                notes = TRIM(BOTH E'\n' FROM CONCAT(COALESCE(notes, ''), E'\n', 'Ordonnance révoquée par le médecin')),
                "updatedAt" = now()
          WHERE "prescriptionId" = $1 AND "isActive" = true`,
        [prescriptionId],
      );
      const open = await this.dataSource.getRepository(RxRequestEntity).find({
        where: { prescriptionId, status: In([RxRequestStatus.SENT, RxRequestStatus.ACCEPTED, RxRequestStatus.PREPARING, RxRequestStatus.READY]) },
        select: ['id'],
      });
      for (const { id } of open) {
        const req = await this.ledger.transaction(async (tx) => {
          const r = await tx.manager.getRepository(RxRequestEntity).createQueryBuilder('r').setLock('pessimistic_write').where('r.id = :id', { id }).getOne();
          if (!r || ![RxRequestStatus.SENT, RxRequestStatus.ACCEPTED, RxRequestStatus.PREPARING, RxRequestStatus.READY].includes(r.status)) return null;
          if (HOLDING_STATUSES.includes(r.status) && r.reservations.length) {
            await this.ledger.release(tx, {
              clinicId: r.clinicId,
              userId: event.byUserId ?? null,
              source: { type: MovementSourceType.RX_REQUEST, id: r.id, number: r.number },
              holds: r.reservations,
            });
          }
          r.reservations = [];
          r.status = RxRequestStatus.CANCELLED;
          r.expiresAt = null;
          r.statusHistory = [...r.statusHistory, { status: RxRequestStatus.CANCELLED, at: new Date().toISOString(), byUserId: event.byUserId ?? null, note: 'Ordonnance révoquée' } as any];
          return tx.manager.save(r);
        });
        if (req) await this.notifier.toPharmacy(RX_JOURNEY_EVENT.REQUEST_CANCELLED, req);
      }
    } catch (err: any) {
      // Never fail the doctor's revoke because of the pharmacy side
      console.error(`[rx-journey] revoke follow-up failed for ${prescriptionId}: ${err?.message}`);
    }
  }

  // ── Favourites ─────────────────────────────────────────────────────────

  async favourites(userId: string) {
    return this.dataSource.query(
      `SELECT f.clinic_id AS id, c.name, c."logoImageUrl" AS logo, b.address, b.wilaya, b.commune, b."phoneNumber" AS phone,
              b.latitude AS lat, b.longitude AS lng, f.created_at AS "createdAt"
         FROM patient_favorite_pharmacy f
         JOIN clinic c ON c.id = f.clinic_id
         LEFT JOIN LATERAL (
           SELECT * FROM clinic_branch b WHERE b.clinic_id = c.id AND b."isActive" ORDER BY b."isMainBranch" DESC LIMIT 1
         ) b ON true
        WHERE f.user_id = $1
        ORDER BY f.created_at DESC`,
      [userId],
    );
  }

  /** Accepts a pharmacy id or one of its branch ids (search cards list branches). */
  private async resolvePharmacyId(id: string): Promise<string | null> {
    const [row] = await this.dataSource.query(
      `SELECT c.id FROM clinic c WHERE c.id = $1 AND c.facility_type = 'PHARMACY'
       UNION ALL
       SELECT c.id FROM clinic_branch b JOIN clinic c ON c.id = b.clinic_id WHERE b.id = $1 AND c.facility_type = 'PHARMACY'
       LIMIT 1`,
      [id],
    );
    return row?.id ?? null;
  }

  async addFavourite(userId: string, id: string) {
    const clinicId = await this.resolvePharmacyId(id);
    if (!clinicId) throw new NotFoundException('Pharmacy not found');
    const repo = this.dataSource.getRepository(PatientFavoritePharmacyEntity);
    if ((await repo.count({ where: { userId } })) >= MAX_FAVOURITES) throw new BadRequestException(`At most ${MAX_FAVOURITES} favourite pharmacies`);
    await repo.createQueryBuilder().insert().values({ userId, clinicId }).orIgnore().execute();
    return { ok: true };
  }

  async removeFavourite(userId: string, id: string) {
    const clinicId = (await this.resolvePharmacyId(id)) ?? id;
    await this.dataSource.getRepository(PatientFavoritePharmacyEntity).delete({ userId, clinicId });
    return { ok: true };
  }

  // ── Addresses ──────────────────────────────────────────────────────────

  addresses(userId: string) {
    return this.dataSource.getRepository(PatientAddressEntity).find({ where: { userId }, order: { isDefault: 'DESC', createdAt: 'ASC' } });
  }

  async addAddress(userId: string, dto: AddressDto) {
    const repo = this.dataSource.getRepository(PatientAddressEntity);
    const count = await repo.count({ where: { userId } });
    if (count >= MAX_ADDRESSES) throw new BadRequestException(`At most ${MAX_ADDRESSES} addresses`);
    return this.dataSource.transaction(async (m) => {
      const isDefault = dto.isDefault ?? count === 0;
      if (isDefault) await m.update(PatientAddressEntity, { userId }, { isDefault: false });
      return m.save(m.create(PatientAddressEntity, { ...this.cleanAddress(dto), userId, isDefault }));
    });
  }

  async updateAddress(userId: string, id: string, dto: UpdateAddressDto) {
    return this.dataSource.transaction(async (m) => {
      const address = await m.findOne(PatientAddressEntity, { where: { id, userId } });
      if (!address) throw new NotFoundException('Address not found');
      if (dto.isDefault) await m.update(PatientAddressEntity, { userId, id: Not(id) }, { isDefault: false });
      Object.assign(address, this.cleanAddress(dto));
      if (dto.isDefault !== undefined) address.isDefault = dto.isDefault;
      return m.save(address);
    });
  }

  async removeAddress(userId: string, id: string) {
    const repo = this.dataSource.getRepository(PatientAddressEntity);
    const address = await repo.findOne({ where: { id, userId } });
    if (!address) throw new NotFoundException('Address not found');
    await repo.delete({ id, userId });
    if (address.isDefault) {
      const next = await repo.findOne({ where: { userId }, order: { createdAt: 'ASC' } });
      if (next) await repo.update({ id: next.id }, { isDefault: true });
    }
    return { ok: true };
  }

  // ── Internals ──────────────────────────────────────────────────────────

  private cleanAddress(dto: Partial<AddressDto>) {
    const out: Partial<PatientAddressEntity> = {};
    for (const k of ['label', 'addressLine', 'wilaya', 'commune', 'phone', 'instructions'] as const) {
      if (dto[k] !== undefined) (out as any)[k] = String(dto[k]).trim() || null;
    }
    if (dto.lat !== undefined) out.lat = dto.lat;
    if (dto.lng !== undefined) out.lng = dto.lng;
    if (out.label === null || out.addressLine === null) throw new BadRequestException('Label and address are required');
    return out;
  }

  /**
   * The prescribing doctor sends the prescription to a Shiffa pharmacy chosen
   * with the patient, during the consultation. It creates the same pickup
   * request the patient would create in the app; the patient is notified and
   * can cancel it from "My pharmacy orders".
   */
  async sendFromDoctor(doctorUserId: string, prescriptionId: string, pharmacyId: string) {
    const rx = await this.dataSource.getRepository(PrescriptionEntity).findOne({
      where: { id: prescriptionId },
      relations: { doctor: true },
    });
    if (!rx) throw new NotFoundException('Prescription not found');
    if (rx.doctor?.userId !== doctorUserId) {
      throw new ForbiddenException('Only the prescribing doctor can send this prescription');
    }
    if (!rx.userId) {
      throw new BadRequestException({
        code: 'NO_PATIENT_ACCOUNT',
        message: 'This patient has no Shiffa account: print the prescription instead',
      });
    }
    const full = await this.loadOwnedRx(rx.userId, rx.id);
    const items = this.remainingItems(full, await this.requestedItemIds(full.id)).filter((i) => i.qty > 0);
    if (!items.length) {
      throw new BadRequestException({ code: 'ITEM_NOT_AVAILABLE', message: 'Every medication is already dispensed or requested' });
    }
    const dto = {
      prescriptionId: rx.id,
      selections: [{ pharmacyId, itemIds: items.map((i) => i.key) }],
      fulfillmentMode: FulfillmentMode.PICKUP,
      note: 'Sent by your doctor during the consultation',
    } as CreateRxRequestDto;
    return this.createRequests(rx.userId, dto);
  }

  private async loadOwnedRx(userId: string, id: string): Promise<PrescriptionEntity> {
    const rx = await this.dataSource.getRepository(PrescriptionEntity).findOne({
      where: { id },
      relations: { items: true, doctor: { user: true }, clinic: true },
    });
    if (!rx) throw new NotFoundException('Prescription not found');
    if (rx.userId !== userId && !(await this.isFamilyBooker(userId, rx.patientId))) {
      throw new ForbiddenException('This prescription is not yours');
    }
    return rx;
  }

  /**
   * A family member with BOOK (or MANAGE) access may send the prescription of
   * the person they follow to a pharmacy; the request is then theirs (they
   * pick it up or receive the delivery).
   */
  private async isFamilyBooker(userId: string, patientId: string | null | undefined): Promise<boolean> {
    if (!patientId) return false;
    const rows = await this.dataSource
      .query(
        `SELECT 1 FROM family_link
          WHERE patient_id = $1 AND grantee_user_id = $2 AND status = 'ACTIVE'
            AND permission IN ('BOOK', 'MANAGE') LIMIT 1`,
        [patientId, userId],
      )
      .catch(() => []);
    return rows.length > 0;
  }

  /** Lines not yet dispensed (remaining quantity), as matching items. Lines already sent to a pharmacy are excluded. */
  private remainingItems(rx: PrescriptionEntity, takenIds: Set<string> = new Set()): MatchItem[] {
    return (rx.items ?? [])
      .slice()
      .sort((a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0))
      .filter((i) => !takenIds.has(i.id))
      .map((i) => ({
        key: i.id,
        medicationId: i.medicationId ?? null,
        dci: i.dci ?? null,
        name: i.medicationName,
        qty: Math.max(0, (i.quantity ?? 1) - (i.dispensedQty ?? 0)),
        genericAllowed: i.isGenericAllowed !== false,
      }))
      .filter((i) => i.qty > 0);
  }

  private rxSummary(rx: PrescriptionEntity) {
    return {
      id: rx.id,
      number: rx.prescriptionNumber,
      date: rx.prescriptionDate,
      expiryDate: rx.expiryDate ?? null,
      doctorName: doctorName(rx),
      clinicName: (rx.clinic as any)?.name ?? null,
      dispensingStatus: rx.dispensingStatus,
      items: (rx.items ?? [])
        .slice()
        .sort((a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0))
        .map((i) => ({
          id: i.id,
          name: i.medicationName,
          dosage: i.dosage ?? null,
          frequency: i.frequency ?? null,
          quantity: i.quantity,
          remaining: Math.max(0, (i.quantity ?? 1) - (i.dispensedQty ?? 0)),
        })),
    };
  }

  /** Prescription lines already sent to a pharmacy (open requests). */
  private async requestedItemIds(prescriptionId: string): Promise<Set<string>> {
    const open = await this.dataSource.getRepository(RxRequestEntity).find({
      where: { prescriptionId, status: In(OPEN_STATUSES) },
      select: ['id', 'itemIds'],
    });
    return new Set(open.flatMap((r) => r.itemIds));
  }

  private async resolveOrigin(userId: string, loc: LocationDto): Promise<{ lat: number; lng: number }> {
    if (loc.lat != null && loc.lng != null) return { lat: loc.lat, lng: loc.lng };
    const address = await this.dataSource.getRepository(PatientAddressEntity).findOne({ where: { userId, isDefault: true } });
    if (address?.lat != null && address.lng != null) return { lat: address.lat, lng: address.lng };
    const patient = await this.dataSource.getRepository(PatientEntity).findOne({ where: { userId } as any });
    if (patient?.latitude != null && patient.longitude != null) return { lat: patient.latitude, lng: patient.longitude };
    throw new BadRequestException({ code: 'LOCATION_REQUIRED', message: 'Share your location or add an address' });
  }

  private async resolvePrompt(userId: string, prescriptionId: string, status: RxPromptStatus) {
    await this.dataSource
      .getRepository(RxPromptEntity)
      .update({ userId, prescriptionId, status: RxPromptStatus.PENDING }, { status, resolvedAt: new Date() });
  }

  private async requestView(userId: string, id: string, loaded?: RxRequestEntity) {
    const r = loaded ?? (await this.dataSource.getRepository(RxRequestEntity).findOne({ where: { id, userId } }));
    if (!r || r.userId !== userId) throw new NotFoundException('Request not found');
    const [pharmacy] = await this.dataSource.query(
      `SELECT c.name, c."logoImageUrl" AS logo, b.address, b.wilaya, b.commune, b."phoneNumber" AS phone, b.latitude AS lat, b.longitude AS lng,
              b."openingTime" AS "openingTime", b."closingTime" AS "closingTime"
         FROM clinic c
         LEFT JOIN LATERAL (SELECT * FROM clinic_branch b WHERE b.clinic_id = c.id AND b."isActive" ORDER BY b."isMainBranch" DESC LIMIT 1) b ON true
        WHERE c.id = $1`,
      [r.clinicId],
    );
    const rx = await this.dataSource.getRepository(PrescriptionEntity).findOne({ where: { id: r.prescriptionId }, relations: { items: true, doctor: { user: true } } });
    const items = (rx?.items ?? []).filter((i) => r.itemIds.includes(i.id)).map((i) => ({ id: i.id, name: i.medicationName, dosage: i.dosage ?? null, quantity: i.quantity }));
    const showCode = [...HOLDING_STATUSES, RxRequestStatus.OUT_FOR_DELIVERY].includes(r.status);
    return {
      id: r.id,
      number: r.number,
      groupId: r.groupId,
      status: r.status,
      fulfillmentMode: r.fulfillmentMode,
      deliveryAddress: r.deliveryAddress,
      deliveryFee: r.deliveryFee,
      prescription: rx ? { id: rx.id, number: rx.prescriptionNumber, doctorName: doctorName(rx) } : null,
      pharmacy: { id: r.clinicId, ...(pharmacy ?? {}) },
      items,
      quoteLines: r.quoteLines,
      quotedTotal: r.quotedTotal,
      estimatedReadyAt: r.estimatedReadyAt,
      pickupCode: showCode ? r.pickupCode : null,
      rejectionReason: r.rejectionReason,
      rejectionText: r.rejectionText,
      patientNote: r.patientNote,
      pharmacyNote: r.pharmacyNote,
      statusHistory: r.statusHistory,
      expiresAt: r.expiresAt,
      distanceKm: r.distanceKm,
      delivery: r.fulfillmentMode === FulfillmentMode.DELIVERY || r.dispenseId ? await this.deliveries.forPatient(userId, r.id) : null,
      createdAt: r.createdAt,
    };
  }
}
