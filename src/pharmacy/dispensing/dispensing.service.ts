import { PharmacyRxCopyService } from '../rx-copy/rx-copy.service';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, EntityManager, In, MoreThan, Repository } from 'typeorm';
import { NotificationChannel, dispensing_status, prescription_status } from 'src/common/enum/all.enum';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { PrescriptionItemEntity } from 'src/prescription_item/entity/prescription_item.entity';
import { PrescriptionHistoryEntity } from 'src/prescription_history/entity/prescription_history.entity';
import { PrescriptionSigningService } from 'src/prescription/services/prescription-signing.service';
import { UserEntity } from 'src/user/entity/user.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { isFullNameQuery, matchesFullName, matchesPhone, phoneKey } from 'src/common/utils/patient-match';
import { PharmacyContext, requireBranch } from '../common/pharmacy-access.guard';
import { buildExport } from '../common/export.util';
import { PharmacySequenceService } from '../sequence/pharmacy-sequence.service';
import { PharmacyDocType } from '../sequence/pharmacy-sequence.entity';
import { StockLedgerService } from '../stock/stock-ledger.service';
import { PharmacyProductEntity, ProductStatus } from '../products/entity/pharmacy-product.entity';
import { LotStatus, PharmacyLotEntity } from '../products/entity/pharmacy-lot.entity';
import { SalesService } from '../sales/sales.service';
import { PharmacySaleItemEntity, SaleType } from '../sales/entity/sale.entity';
import {
  DispenseChannel,
  ExternalPrescriptionEntity,
  ExternalPrescriptionItemEntity,
  PrescriptionAccessLogEntity,
  PrescriptionDispenseEntity,
  PrescriptionDispenseItemEntity,
  PsychotropeRegisterEntryEntity,
  SubstitutionReason,
} from './entity/dispensing.entity';
import { CreateExternalPrescriptionDto, DispenseDto, DispenseHistoryQueryDto } from './dto/dispensing.dto';
import { FulfillmentMode, HOLDING_STATUSES, OPEN_STATUSES, RxRequestEntity, RxRequestStatus } from '../rx-journey/entity/rx-journey.entity';
import { MovementSourceType } from '../stock/entity/pharmacy-stock-movement.entity';
import { DeliveriesService } from '../delivery/deliveries.service';

/** How long a QR scan / patient search grants access to a prescription. */
const ACCESS_WINDOW_MS = 12 * 60 * 60 * 1000;
const DISPENSABLE_RX = [prescription_status.FINALIZED, prescription_status.ACTIVE, prescription_status.PARTIALLY_FILLED];

export interface ProductMatch {
  productId: string;
  name: string;
  dci: string | null;
  available: number;
  salePrice: number;
  isExact: boolean;
  isGeneric: boolean;
  isPsychotrope: boolean;
  psychotropeList: string | null;
  fefoLot: { id: string; batchNumber: string; expiryDate: string | null; available: number } | null;
}

export interface DispenseView {
  kind: 'RX' | 'EXTERNAL';
  id: string;
  number: string | null;
  date: string | null;
  expiryDate: string | null;
  prescriberName: string | null;
  prescriberId: string | null;
  prescriberUserId: string | null;
  clinicName: string | null;
  patientName: string | null;
  patientAge: number | null;
  patientId: string | null;
  dispensingStatus: string;
  verification: { status: string; reason?: string; signedAt?: string | Date | null } | null;
  dispensable: boolean;
  blockReason: string | null;
  diagnosisHidden: true;
  items: Array<{
    itemId: string;
    name: string;
    dci: string | null;
    dosage: string | null;
    form: string | null;
    frequency: string | null;
    durationDays: number | null;
    instructions: string | null;
    quantity: number;
    dispensedQty: number;
    remaining: number;
    isGenericAllowed: boolean;
    matches: ProductMatch[];
  }>;
}

/**
 * Prescription dispensing (XpertPharm plan step 07).
 *
 * Rules:
 *  - a pharmacy can open a Shiffa prescription only through its QR token, a
 *    patient search (phone + birth year), a request addressed to it (step 08)
 *    or a dispense it already made; each opening is logged;
 *  - signature, revocation and expiry are checked with the same logic as the
 *    public verification page; drafts, revoked, cancelled and expired
 *    prescriptions cannot be dispensed;
 *  - quantities are in boxes; partial dispensing is supported per line;
 *  - a different product than prescribed is a substitution: allowed when the
 *    doctor allowed generics and the DCI matches, or with the prescriber's
 *    approval (PRESCRIBER_APPROVED);
 *  - controlled drugs need a pharmacist (not a technician) and the patient's
 *    ID document, and are written to the legal register;
 *  - stock leaves the pharmacy's own lots through a PRESCRIPTION sale in the
 *    same transaction as the prescription update.
 */
@Injectable()
export class DispensingService {
  constructor(
    @InjectRepository(PrescriptionDispenseEntity) private readonly dispenses: Repository<PrescriptionDispenseEntity>,
    @InjectRepository(ExternalPrescriptionEntity) private readonly externals: Repository<ExternalPrescriptionEntity>,
    @InjectRepository(PsychotropeRegisterEntryEntity) private readonly register: Repository<PsychotropeRegisterEntryEntity>,
    @InjectRepository(PrescriptionAccessLogEntity) private readonly accessLog: Repository<PrescriptionAccessLogEntity>,
    private readonly dataSource: DataSource,
    private readonly signing: PrescriptionSigningService,
    private readonly ledger: StockLedgerService,
    private readonly sales: SalesService,
    private readonly sequences: PharmacySequenceService,
    private readonly deliveries: DeliveriesService,
    private readonly rxCopies: PharmacyRxCopyService,
  ) {}

  // ── Intake channel A: QR / token ────────────────────────────────────────

  async byToken(ctx: PharmacyContext, token: string): Promise<DispenseView> {
    const rx = await this.dataSource.getRepository(PrescriptionEntity).findOne({
      where: [{ verificationToken: token }, ...(isUuid(token) ? [{ id: token }] : [])],
    });
    if (!rx) throw new NotFoundException('Prescription not found');
    await this.logAccess(ctx, rx.id, DispenseChannel.QR);
    return this.buildRxView(ctx, rx.id);
  }

  // ── Intake channel B: patient search (phone, optional birth year) ──────

  /**
   * Counter search: the patient's phone number or full name (2+ words, all
   * must match), optionally narrowed by birth year (families share phones).
   * Covers patients with an account (phone on the user) and patients only
   * registered at a clinic (encrypted phone/name on the patient record): the
   * open prescriptions are the candidates, matched after decryption.
   */
  async searchPatient(ctx: PharmacyContext, phone?: string, birthYear?: number, name?: string) {
    const byPhone = phoneKey(phone).length >= 9;
    const byName = isFullNameQuery(name);
    if (!byPhone && !byName) throw new BadRequestException('Enter the full phone number or the full name');

    // 1. Patients with an account: phone stored on the user (plain)
    const patientRepo = this.dataSource.getRepository(PatientEntity);
    const candidates = new Map<string, PatientEntity>();
    if (byPhone) {
      const users: UserEntity[] = await this.dataSource
        .getRepository(UserEntity)
        .createQueryBuilder('u')
        .where(`right(regexp_replace(u."phoneNumber", '\\D', '', 'g'), 9) = :last9`, { last9: phoneKey(phone) })
        .getMany();
      if (users.length) {
        for (const p of await patientRepo.find({ where: { userId: In(users.map((u) => u.id)) } })) candidates.set(p.id, p);
      }
    }
    // 2. Patients of open prescriptions (phone / name encrypted): match after decryption
    const openRx: Array<{ patient_id: string | null; user_id: string | null }> = await this.dataSource.query(
      `SELECT DISTINCT r.patient_id, r.user_id FROM prescription r
        WHERE r.status::text = ANY($1) AND r."dispensingStatus"::text IS DISTINCT FROM 'DISPENSED'
          AND (r."expiryDate" IS NULL OR r."expiryDate" >= now()::date)
          AND r."prescriptionDate" > now() - interval '180 days'
        LIMIT 3000`,
      [DISPENSABLE_RX],
    ).catch(() => []);
    const pIds = openRx.map((r) => r.patient_id).filter(Boolean) as string[];
    const uIds = openRx.map((r) => r.user_id).filter(Boolean) as string[];
    if (pIds.length || uIds.length) {
      const where: any[] = [];
      if (pIds.length) where.push({ id: In(pIds) });
      if (uIds.length) where.push({ userId: In(uIds) });
      for (const p of await patientRepo.find({ where })) {
        if ((!byPhone || matchesPhone(String(phone), p.phoneNumber)) && (!byName || matchesFullName(String(name), p.firstName, p.lastName))) {
          candidates.set(p.id, p);
        }
      }
    }
    // name + phone both given: both must match (account patients came by phone only)
    let patients = [...candidates.values()];
    if (byName) patients = patients.filter((p) => matchesFullName(String(name), p.firstName, p.lastName));
    if (!patients.length) return [];

    // Optional filter: several family members often share one phone number
    const matching = birthYear
      ? patients.filter((p) => p.dateOfBirth && new Date(p.dateOfBirth).getFullYear() === birthYear)
      : patients;
    if (!matching.length) return [];
    const userIds = [...new Set(matching.map((p) => p.userId).filter(Boolean))] as string[];

    const rxs = await this.dataSource.getRepository(PrescriptionEntity).find({
      where: [
        { userId: In(userIds), status: In(DISPENSABLE_RX) },
        { patientId: In(matching.map((p) => p.id)), status: In(DISPENSABLE_RX) },
      ],
      relations: { doctor: { user: true }, items: true },
      order: { prescriptionDate: 'DESC' },
      take: 30,
    });
    const today = todayIso();
    const open = rxs.filter(
      (r) => r.dispensingStatus !== dispensing_status.DISPENSED && (!r.expiryDate || isoDate(r.expiryDate) >= today),
    );
    for (const r of open) await this.logAccess(ctx, r.id, DispenseChannel.SEARCH);
    // First name + last initial so the pharmacist can confirm with the person at the counter
    const byPatient = new Map(matching.map((p) => [p.id, p]));
    const byUser = new Map(matching.filter((p) => p.userId).map((p) => [p.userId as string, p]));
    const shortName = (r: PrescriptionEntity) => {
      const p = (r.patientId && byPatient.get(r.patientId)) || (r.userId && byUser.get(r.userId)) || null;
      if (!p) return null;
      return [p.firstName, p.lastName ? `${p.lastName.trim().charAt(0).toUpperCase()}.` : ''].filter(Boolean).join(' ') || null;
    };
    return open.map((r) => ({
      id: r.id,
      patientName: shortName(r),
      number: r.prescriptionNumber,
      date: r.prescriptionDate,
      expiryDate: r.expiryDate,
      doctorName: doctorName(r),
      itemCount: r.items?.length ?? 0,
      dispensingStatus: r.dispensingStatus,
    }));
  }

  /** Re-open a prescription this pharmacy legitimately reached recently. */
  async openPrescription(ctx: PharmacyContext, id: string): Promise<DispenseView> {
    await this.assertAccess(ctx, id);
    return this.buildRxView(ctx, id);
  }

  // ── Intake channel D: paper / external prescription ─────────────────────

  async createExternal(ctx: PharmacyContext, dto: CreateExternalPrescriptionDto) {
    const ext = await this.externals.save(
      this.externals.create({
        clinicId: ctx.clinicId,
        prescriberName: dto.prescriberName.trim(),
        prescriberSpecialty: dto.prescriberSpecialty ?? null,
        prescriberPhone: dto.prescriberPhone ?? null,
        prescriberOrderNumber: dto.prescriberOrderNumber ?? null,
        prescriberFacility: dto.prescriberFacility ?? null,
        prescriptionDate: dto.prescriptionDate,
        patientName: dto.patientName.trim(),
        patientPhone: dto.patientPhone ?? null,
        patientBirthYear: dto.patientBirthYear ?? null,
        notes: dto.notes ?? null,
        createdById: ctx.userId,
        updatedById: ctx.userId,
        items: dto.items.map((i, position) => ({
          name: i.name.trim(),
          medicationId: i.medicationId ?? null,
          productId: i.productId ?? null,
          dosage: i.dosage ?? null,
          frequency: i.frequency ?? null,
          durationDays: i.durationDays ?? null,
          quantity: i.quantity,
          dispensedQty: 0,
          instructions: i.instructions ?? null,
          position,
        })) as ExternalPrescriptionItemEntity[],
      }),
    );
    return this.buildExternalView(ctx, ext.id);
  }

  async openExternal(ctx: PharmacyContext, id: string) {
    return this.buildExternalView(ctx, id);
  }

  // ── Dispense ────────────────────────────────────────────────────────────

  async dispense(ctx: PharmacyContext, dto: DispenseDto) {
    requireBranch(ctx);
    if (!dto.prescriptionId && !dto.externalPrescriptionId) throw new BadRequestException('Prescription required');
    if (dto.requestId) {
      if (!dto.prescriptionId) throw new BadRequestException('A patient request needs its prescription');
      dto.channel = DispenseChannel.REQUEST;
    }

    // Verification uses the public verification logic (signature, revocation, expiry)
    let verification: { status: string; reason?: string } | null = null;
    if (dto.prescriptionId) {
      await this.assertAccess(ctx, dto.prescriptionId);
      const rx0 = await this.dataSource.getRepository(PrescriptionEntity).findOneOrFail({ where: { id: dto.prescriptionId } });
      verification = await this.signing.verifyToken(rx0.verificationToken ?? rx0.id);
      const block = blockReasonFor(rx0, verification);
      if (block) throw new BadRequestException({ code: 'NOT_DISPENSABLE', message: block });
    }

    const dispenseId = await this.ledger.transaction(async (tx) => {
      const { manager } = tx;
      const products = await manager.find(PharmacyProductEntity, {
        where: { id: In([...new Set(dto.lines.map((l) => l.productId))]), clinicId: ctx.clinicId },
      });
      const productById = new Map(products.map((p) => [p.id, p]));
      if (productById.size !== new Set(dto.lines.map((l) => l.productId)).size) throw new BadRequestException('Unknown product');

      // Channel C: a patient request — its reserved stock is released so the sale can take it
      const request = dto.requestId ? await this.lockRequest(tx.manager, ctx, dto) : null;
      if (request?.reservations.length) {
        await this.ledger.release(tx, {
          clinicId: ctx.clinicId,
          userId: ctx.userId,
          source: { type: MovementSourceType.RX_REQUEST, id: request.id, number: request.number },
          holds: request.reservations,
        });
        request.reservations = [];
      }

      // Controlled drugs: pharmacist + ID document
      const hasPsychotrope = dto.lines.some((l) => productById.get(l.productId)!.isPsychotrope);
      if (hasPsychotrope) {
        if (!ctx.isOwner && ctx.role !== 'PHARMACIST') {
          throw new ForbiddenException('Only a pharmacist can dispense controlled drugs');
        }
        if (!(dto.patientIdDocument ?? '').trim()) {
          throw new BadRequestException({ code: 'ID_DOCUMENT_REQUIRED', message: "The patient's ID document is required for controlled drugs" });
        }
      }

      // Load + lock the source, validate every line
      const src = dto.prescriptionId
        ? await this.prepareRxLines(manager, ctx, dto, productById)
        : await this.prepareExternalLines(manager, ctx, dto, productById);

      const number = await this.sequences.next(manager, ctx.clinicId, PharmacyDocType.DISP);
      const dispense = await manager.save(
        PrescriptionDispenseEntity,
        manager.create(PrescriptionDispenseEntity, {
          clinicId: ctx.clinicId,
          branchId: ctx.branchId,
          number,
          prescriptionId: dto.prescriptionId ?? null,
          externalPrescriptionId: dto.externalPrescriptionId ?? null,
          patientId: src.patientId,
          patientName: src.patientName,
          prescriberName: src.prescriberName,
          prescriptionNumber: src.number,
          pharmacistId: ctx.userId,
          channel: dto.channel,
          isPartial: src.isPartial,
          notes: dto.notes ?? null,
          createdById: ctx.userId,
          updatedById: ctx.userId,
        }),
      );
      await manager.save(
        PrescriptionDispenseItemEntity,
        src.lines.map((l) =>
          manager.create(PrescriptionDispenseItemEntity, {
            dispenseId: dispense.id,
            prescriptionItemId: l.itemId,
            externalItemId: l.externalItemId,
            prescribedName: l.prescribedName.slice(0, 255),
            productId: l.product.id,
            productName: l.product.name,
            qty: l.qty,
            isSubstitution: l.isSubstitution,
            substitutionReason: l.substitutionReason,
            notes: l.notes,
          }),
        ),
      );

      // The sale takes the stock (FEFO or scanned lot) and handles payment / cash
      const sale = await this.sales.createInTx(
        tx,
        ctx,
        {
          lines: src.lines.map((l) => ({
            productId: l.product.id,
            lotId: l.lotId ?? undefined,
            qty: l.qty,
            discountRate: l.discountRate,
            prescriptionItemId: l.itemId ?? undefined,
          })),
          payments: dto.payments,
          patientInsuranceId: dto.patientInsuranceId,
          patientId: src.patientId ?? undefined,
          customerName: src.patientName ?? undefined,
          notes: `${number}${src.number ? ` · ${src.number}` : ''}`,
        },
        SaleType.PRESCRIPTION,
        { dispenseId: dispense.id },
      );
      dispense.saleId = sale.id;
      dispense.pharmacyRequestId = request?.id ?? null;
      await manager.save(PrescriptionDispenseEntity, dispense);

      if (request) {
        request.dispenseId = dispense.id;
        request.expiresAt = null;
        // Pickup ends here; a delivery stays READY until it leaves with the courier
        const next = request.fulfillmentMode === FulfillmentMode.PICKUP ? RxRequestStatus.PICKED_UP : RxRequestStatus.READY;
        if (next !== request.status) {
          request.status = next;
          request.statusHistory = [...request.statusHistory, { status: next, at: new Date().toISOString(), byUserId: ctx.userId, note: number }];
        }
        await manager.save(RxRequestEntity, request);
        if (request.fulfillmentMode === FulfillmentMode.DELIVERY) await this.deliveries.createInTx(manager, ctx, request, sale.id);
      }

      // Legal register for controlled drugs (one entry per lot actually used)
      if (hasPsychotrope) {
        const saleItems = await manager.find(PharmacySaleItemEntity, { where: { saleId: sale.id } });
        for (const si of saleItems) {
          const product = productById.get(si.productId)!;
          if (!product.isPsychotrope) continue;
          const lot = await manager.findOneOrFail(PharmacyLotEntity, { where: { id: si.lotId } });
          await manager.save(
            PsychotropeRegisterEntryEntity,
            manager.create(PsychotropeRegisterEntryEntity, {
              clinicId: ctx.clinicId,
              entryNumber: await this.sequences.next(manager, ctx.clinicId, PharmacyDocType.PSY),
              productId: product.id,
              productName: product.name,
              psychotropeList: product.psychotropeList,
              lotId: lot.id,
              batchNumber: lot.batchNumber,
              qty: si.qty,
              stockAfter: lot.quantity,
              dispenseId: dispense.id,
              prescriptionNumber: src.number,
              prescriberName: src.prescriberName ?? '—',
              prescriberOrderNumber: src.prescriberOrderNumber,
              patientName: src.patientName ?? '—',
              patientAddress: dto.patientAddress ?? null,
              patientIdDocument: dto.patientIdDocument!.trim(),
              pharmacistId: ctx.userId,
            }),
          );
        }
      }

      await src.commit(dispense);
      // The pharmacy's own copy of the prescription: what was served here, what was not
      await this.rxCopies.sync(
        manager,
        ctx.clinicId,
        {
          prescriptionId: dto.prescriptionId ?? null,
          externalPrescriptionId: dto.externalPrescriptionId ?? null,
          patientId: src.patientId,
          patientName: src.patientName,
          prescriberName: src.prescriberName,
          number: src.number,
        },
        ctx.userId,
      );

      // Patient notification + domain event (plan step 08 creates reminders from it)
      if (src.notifyUserId) {
        const [pharmacy] = await manager.query(`SELECT name FROM clinic WHERE id = $1`, [ctx.clinicId]);
        tx.events.push({
          name: 'prescription.dispensed',
          payload: {
            eventName: 'prescription.dispensed',
            prescriptionId: dto.prescriptionId,
            patientId: src.notifyUserId,
            channels: [NotificationChannel.IN_APP],
            context: { pharmacyName: pharmacy?.name ?? '' },
            data: {
              prescriptionId: dto.prescriptionId,
              dispenseId: dispense.id,
              pharmacyId: ctx.clinicId,
              partial: src.isPartial,
              items: src.lines.map((l) => ({ prescriptionItemId: l.itemId, productId: l.product.id, productName: l.product.name, qty: l.qty })),
            },
          },
        });
      }
      return dispense.id;
    }, ctx.branchId);

    return this.getDispense(ctx.clinicId, dispenseId);
  }

  /** Validates Shiffa prescription lines; returns a commit() that updates the prescription. */
  private async prepareRxLines(
    manager: EntityManager,
    ctx: PharmacyContext,
    dto: DispenseDto,
    productById: Map<string, PharmacyProductEntity>,
  ) {
    await manager.query(`SELECT id FROM prescription WHERE id = $1 FOR UPDATE`, [dto.prescriptionId]);
    const rx = await manager.findOneOrFail(PrescriptionEntity, {
      where: { id: dto.prescriptionId! },
      relations: { items: true, doctor: { user: true }, patient: { user: true } },
    });
    const itemById = new Map((rx.items ?? []).map((i) => [i.id, i]));
    const requested = new Map<string, number>();
    const lines = dto.lines.map((l) => {
      if (!l.itemId) throw new BadRequestException('Each line must reference a prescription line');
      const item = itemById.get(l.itemId);
      if (!item) throw new BadRequestException('Unknown prescription line');
      const product = productById.get(l.productId)!;
      if (product.status !== ProductStatus.ACTIVE) throw new BadRequestException(`${product.name} is not active`);
      requested.set(item.id, (requested.get(item.id) ?? 0) + l.qty);
      const remaining = Math.max(0, (item.quantity || 1) - (item.dispensedQty || 0));
      if (requested.get(item.id)! > remaining) {
        throw new BadRequestException(`${item.medicationName}: only ${remaining} box(es) left to dispense`);
      }
      const sub = substitutionCheck(item.medicationId, item.dci, item.isGenericAllowed, product, l.substitutionReason);
      if (sub.error) throw new BadRequestException(`${item.medicationName}: ${sub.error}`);
      return {
        itemId: item.id,
        externalItemId: null as string | null,
        prescribedName: item.medicationName || '',
        product,
        lotId: l.lotId ?? null,
        qty: l.qty,
        discountRate: l.discountRate ?? 0,
        isSubstitution: sub.isSubstitution,
        substitutionReason: sub.isSubstitution ? sub.reason : null,
        notes: l.notes ?? null,
      };
    });

    const isPartial = (rx.items ?? []).some((i) => (i.dispensedQty || 0) + (requested.get(i.id) ?? 0) < (i.quantity || 1));
    const patientName = rxPatientName(rx);
    return {
      lines,
      isPartial,
      number: rx.prescriptionNumber,
      patientId: rx.patientId ?? null,
      patientName,
      prescriberName: doctorName(rx),
      prescriberOrderNumber: null as string | null,
      notifyUserId: (rx.userId ?? (rx.patient as any)?.userId ?? null) as string | null,
      commit: async (dispense: PrescriptionDispenseEntity) => {
        const now = new Date();
        for (const item of rx.items ?? []) {
          const add = requested.get(item.id);
          if (!add) continue;
          item.dispensedQty = (item.dispensedQty || 0) + add;
          item.isDispensed = item.dispensedQty >= (item.quantity || 1);
          item.dispensedAt = now;
          await manager.save(PrescriptionItemEntity, item);
        }
        const all = (rx.items ?? []).every((i) => i.isDispensed);
        const [pharmacy] = await manager.query(`SELECT name FROM clinic WHERE id = $1`, [ctx.clinicId]);
        rx.dispensingStatus = all ? dispensing_status.DISPENSED : dispensing_status.PARTIALLY_DISPENSED;
        rx.status = all ? prescription_status.FILLED : prescription_status.PARTIALLY_FILLED;
        rx.isDispensed = all;
        rx.dispensedAt = now;
        rx.dispensedBy = (pharmacy?.name ?? 'Pharmacie').slice(0, 200);
        rx.dispensingPharmacyId = ctx.clinicId;
        rx.dispensedByUserId = ctx.userId;
        // Save only the dispensing columns (items handled above)
        await manager.update(PrescriptionEntity, { id: rx.id }, {
          dispensingStatus: rx.dispensingStatus,
          status: rx.status,
          isDispensed: rx.isDispensed,
          dispensedAt: rx.dispensedAt,
          dispensedBy: rx.dispensedBy,
          dispensingPharmacyId: rx.dispensingPharmacyId,
          dispensedByUserId: rx.dispensedByUserId,
        });
        await manager.save(
          PrescriptionHistoryEntity,
          manager.create(PrescriptionHistoryEntity, {
            prescriptionId: rx.id,
            action: all ? 'DISPENSED' : 'PARTIALLY_DISPENSED',
            performedBy: ctx.userId,
            performedByType: 'PHARMACIST',
            changeDetails: {
              dispenseId: dispense.id,
              dispenseNumber: dispense.number,
              pharmacyId: ctx.clinicId,
              items: [...requested.entries()].map(([itemId, qty]) => ({ itemId, qty })),
            },
          }),
        );
      },
    };
  }

  private async prepareExternalLines(
    manager: EntityManager,
    ctx: PharmacyContext,
    dto: DispenseDto,
    productById: Map<string, PharmacyProductEntity>,
  ) {
    await manager.query(`SELECT id FROM pharmacy_external_prescription WHERE id = $1 AND clinic_id = $2 FOR UPDATE`, [dto.externalPrescriptionId, ctx.clinicId]);
    const ext = await manager.findOne(ExternalPrescriptionEntity, { where: { id: dto.externalPrescriptionId!, clinicId: ctx.clinicId }, relations: { items: true } });
    if (!ext) throw new NotFoundException('Paper prescription not found');
    const itemById = new Map((ext.items ?? []).map((i) => [i.id, i]));
    const requested = new Map<string, number>();
    const lines = dto.lines.map((l) => {
      const item = l.externalItemId ? itemById.get(l.externalItemId) : undefined;
      if (!item) throw new BadRequestException('Each line must reference a prescription line');
      const product = productById.get(l.productId)!;
      requested.set(item.id, (requested.get(item.id) ?? 0) + l.qty);
      if (requested.get(item.id)! > item.quantity - item.dispensedQty) {
        throw new BadRequestException(`${item.name}: only ${item.quantity - item.dispensedQty} box(es) left to dispense`);
      }
      return {
        itemId: null as string | null,
        externalItemId: item.id,
        prescribedName: item.name,
        product,
        lotId: l.lotId ?? null,
        qty: l.qty,
        discountRate: l.discountRate ?? 0,
        isSubstitution: !!l.substitutionReason,
        substitutionReason: l.substitutionReason ?? null,
        notes: l.notes ?? null,
      };
    });
    const isPartial = (ext.items ?? []).some((i) => i.dispensedQty + (requested.get(i.id) ?? 0) < i.quantity);
    return {
      lines,
      isPartial,
      number: null as string | null,
      patientId: ext.patientId,
      patientName: ext.patientName,
      prescriberName: ext.prescriberName,
      prescriberOrderNumber: ext.prescriberOrderNumber,
      notifyUserId: null as string | null,
      commit: async (_dispense: PrescriptionDispenseEntity) => {
        for (const item of ext.items ?? []) {
          const add = requested.get(item.id);
          if (!add) continue;
          item.dispensedQty += add;
          await manager.save(ExternalPrescriptionItemEntity, item);
        }
        const all = (ext.items ?? []).every((i) => i.dispensedQty >= i.quantity);
        await manager.update(ExternalPrescriptionEntity, { id: ext.id }, { dispensingStatus: all ? 'DISPENSED' : 'PARTIALLY_DISPENSED', updatedById: ctx.userId });
      },
    };
  }

  // ── History / register ──────────────────────────────────────────────────

  async history(ctx: PharmacyContext, q: DispenseHistoryQueryDto) {
    const qb = this.dispenses
      .createQueryBuilder('d')
      .leftJoinAndSelect('d.items', 'i')
      .where('d.clinic_id = :clinicId', { clinicId: ctx.clinicId });
    if (ctx.branchId) qb.andWhere('d.branch_id = :branchId', { branchId: ctx.branchId });
    if (q.from) qb.andWhere('d.created_at >= CAST(:from AS date)', { from: q.from });
    if (q.to) qb.andWhere('d.created_at < CAST(:to AS date) + 1', { to: q.to });
    if (q.q?.trim()) {
      const like = `%${q.q.trim()}%`;
      qb.andWhere(new Brackets((w) => w.where('d.number ILIKE :like', { like }).orWhere('d.prescription_number ILIKE :like').orWhere('d.patient_name ILIKE :like').orWhere('d.prescriber_name ILIKE :like')));
    }
    qb.orderBy('d.createdAt', 'DESC').addOrderBy('d.id', 'DESC');

    if (q.format) {
      const rows = await qb.take(20000).getMany();
      const flat = rows.flatMap((d) => (d.items ?? []).map((i) => ({ d, i })));
      return buildExport(
        flat,
        [
          { header: 'N°', value: (r) => r.d.number },
          { header: 'Date', value: (r) => new Date(r.d.createdAt).toISOString().replace('T', ' ').slice(0, 16) },
          { header: 'Ordonnance', value: (r) => r.d.prescriptionNumber ?? 'Papier' },
          { header: 'Prescripteur', value: (r) => r.d.prescriberName },
          { header: 'Patient', value: (r) => r.d.patientName },
          { header: 'Prescrit', value: (r) => r.i.prescribedName },
          { header: 'Délivré', value: (r) => r.i.productName },
          { header: 'Quantité', value: (r) => r.i.qty },
          { header: 'Substitution', value: (r) => (r.i.isSubstitution ? r.i.substitutionReason ?? 'Oui' : '') },
          { header: 'Partiel', value: (r) => (r.d.isPartial ? 'Oui' : '') },
        ],
        `ordonnancier-${new Date().toISOString().slice(0, 10)}`,
        q.format,
      );
    }
    const page = q.page ?? 1;
    const [items, total] = await qb.skip((page - 1) * 25).take(25).getManyAndCount();
    return { items, total, page, limit: 25 };
  }

  async getDispense(clinicId: string, id: string) {
    const d = await this.dispenses.findOne({ where: { id, clinicId }, relations: { items: true } });
    if (!d) throw new NotFoundException('Dispense not found');
    return d;
  }

  async psychotropeRegister(ctx: PharmacyContext, q: DispenseHistoryQueryDto) {
    if (!ctx.isOwner && ctx.role !== 'PHARMACIST') throw new ForbiddenException('Pharmacist only');
    const qb = this.register.createQueryBuilder('r').where('r.clinic_id = :clinicId', { clinicId: ctx.clinicId });
    if (q.from) qb.andWhere('r.created_at >= CAST(:from AS date)', { from: q.from });
    if (q.to) qb.andWhere('r.created_at < CAST(:to AS date) + 1', { to: q.to });
    if (q.q?.trim()) qb.andWhere('(r.product_name ILIKE :like OR r.patient_name ILIKE :like OR r.entry_number ILIKE :like)', { like: `%${q.q.trim()}%` });
    qb.orderBy('r.createdAt', 'DESC');
    if (q.format) {
      const rows = await qb.take(50000).getMany();
      return buildExport(
        rows.reverse(),
        [
          { header: 'N° registre', value: (r) => r.entryNumber },
          { header: 'Date', value: (r) => new Date(r.createdAt).toISOString().replace('T', ' ').slice(0, 16) },
          { header: 'Produit', value: (r) => r.productName },
          { header: 'Liste', value: (r) => r.psychotropeList },
          { header: 'Lot', value: (r) => r.batchNumber },
          { header: 'Quantité', value: (r) => r.qty },
          { header: 'Stock après', value: (r) => r.stockAfter },
          { header: 'Ordonnance', value: (r) => r.prescriptionNumber ?? 'Papier' },
          { header: 'Prescripteur', value: (r) => r.prescriberName },
          { header: 'N° Ordre', value: (r) => r.prescriberOrderNumber },
          { header: 'Patient', value: (r) => r.patientName },
          { header: 'Adresse', value: (r) => r.patientAddress },
          { header: "Pièce d'identité", value: (r) => r.patientIdDocument },
        ],
        `registre-psychotropes-${new Date().toISOString().slice(0, 10)}`,
        q.format,
      );
    }
    const page = q.page ?? 1;
    const [items, total] = await qb.skip((page - 1) * 50).take(50).getManyAndCount();
    return { items, total, page, limit: 50 };
  }

  // ── Views ───────────────────────────────────────────────────────────────

  private async buildRxView(ctx: PharmacyContext, id: string): Promise<DispenseView> {
    const rx = await this.dataSource.getRepository(PrescriptionEntity).findOne({
      where: { id },
      relations: { items: true, doctor: { user: true }, patient: { user: true }, clinic: true },
    });
    if (!rx) throw new NotFoundException('Prescription not found');
    const verification = await this.signing.verifyToken(rx.verificationToken ?? rx.id);
    const items = (rx.items ?? []).slice().sort((a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0));
    const matches = await this.matchProducts(ctx.clinicId, items.map((i) => ({ medicationId: i.medicationId, dci: i.dci, name: i.medicationName })));
    const block = blockReasonFor(rx, verification);
    return {
      kind: 'RX',
      id: rx.id,
      number: rx.prescriptionNumber,
      date: rx.prescriptionDate ? isoDate(rx.prescriptionDate) : null,
      expiryDate: rx.expiryDate ? isoDate(rx.expiryDate) : null,
      prescriberName: doctorName(rx),
      prescriberId: rx.doctorId,
      prescriberUserId: (rx.doctor as any)?.userId ?? (rx.doctor as any)?.user?.id ?? null,
      clinicName: (rx.clinic as any)?.name ?? null,
      patientName: rxPatientName(rx),
      patientAge: verification.patientAge ?? null,
      patientId: rx.patientId ?? null,
      dispensingStatus: rx.dispensingStatus,
      verification: { status: verification.status, reason: (verification as any).reason, signedAt: verification.signedAt ?? null },
      dispensable: !block,
      blockReason: block,
      diagnosisHidden: true,
      items: items.map((i, idx) => ({
        itemId: i.id,
        name: i.medicationName || '',
        dci: i.dci || null,
        dosage: i.dosage || null,
        form: i.medicationForm || (i.dosageForm as any) || null,
        frequency: i.frequency || null,
        durationDays: i.durationDays ?? null,
        instructions: i.instructions || null,
        quantity: i.quantity || 1,
        dispensedQty: i.dispensedQty || 0,
        remaining: Math.max(0, (i.quantity || 1) - (i.dispensedQty || 0)),
        isGenericAllowed: !!i.isGenericAllowed,
        matches: matches[idx] ?? [],
      })),
    };
  }

  private async buildExternalView(ctx: PharmacyContext, id: string): Promise<DispenseView> {
    const ext = await this.externals.findOne({ where: { id, clinicId: ctx.clinicId }, relations: { items: true } });
    if (!ext) throw new NotFoundException('Paper prescription not found');
    const items = (ext.items ?? []).slice().sort((a, b) => a.position - b.position);
    const matches = await this.matchProducts(ctx.clinicId, items.map((i) => ({ medicationId: i.medicationId, dci: null, name: i.name, productId: i.productId })));
    return {
      kind: 'EXTERNAL',
      id: ext.id,
      number: null,
      date: ext.prescriptionDate,
      expiryDate: null,
      prescriberName: ext.prescriberName,
      prescriberId: null,
      prescriberUserId: null,
      clinicName: ext.prescriberFacility,
      patientName: ext.patientName,
      patientAge: ext.patientBirthYear ? new Date().getFullYear() - ext.patientBirthYear : null,
      patientId: ext.patientId,
      dispensingStatus: ext.dispensingStatus,
      verification: null,
      dispensable: ext.dispensingStatus !== 'DISPENSED',
      blockReason: ext.dispensingStatus === 'DISPENSED' ? 'ALREADY_DISPENSED' : null,
      diagnosisHidden: true,
      items: items.map((i, idx) => ({
        itemId: i.id,
        name: i.name,
        dci: null,
        dosage: i.dosage,
        form: null,
        frequency: i.frequency,
        durationDays: i.durationDays,
        instructions: i.instructions,
        quantity: i.quantity,
        dispensedQty: i.dispensedQty,
        remaining: Math.max(0, i.quantity - i.dispensedQty),
        isGenericAllowed: true,
        matches: matches[idx] ?? [],
      })),
    };
  }

  /**
   * Finds my products for each prescribed line: same catalog medication
   * (exact), then same DCI (generic), then name. Adds the FEFO lot proposal.
   */
  async matchProducts(
    clinicId: string,
    lines: Array<{ medicationId: string | null; dci: string | null; name: string; productId?: string | null }>,
  ): Promise<ProductMatch[][]> {
    const repo = this.dataSource.getRepository(PharmacyProductEntity);
    const result: ProductMatch[][] = [];
    for (const line of lines) {
      const found = new Map<string, { p: PharmacyProductEntity; exact: boolean; generic: boolean }>();
      if (line.productId) {
        const p = await repo.findOne({ where: { id: line.productId, clinicId } });
        if (p) found.set(p.id, { p, exact: true, generic: false });
      }
      if (line.medicationId) {
        for (const p of await repo.find({ where: { clinicId, medicationId: line.medicationId, status: ProductStatus.ACTIVE } })) {
          found.set(p.id, { p, exact: true, generic: false });
        }
      }
      if (line.dci?.trim()) {
        const generics = await repo
          .createQueryBuilder('p')
          .where('p.clinic_id = :clinicId AND p.deleted_at IS NULL AND p.status = :st', { clinicId, st: ProductStatus.ACTIVE })
          .andWhere('lower(p.dci) = lower(:dci)', { dci: line.dci.trim() })
          .take(10)
          .getMany();
        for (const p of generics) if (!found.has(p.id)) found.set(p.id, { p, exact: false, generic: true });
      }
      if (found.size < 3 && line.name?.trim()) {
        const word = line.name.trim().split(/\s+/)[0]!;
        if (word.length >= 3) {
          const byName = await repo
            .createQueryBuilder('p')
            .where('p.clinic_id = :clinicId AND p.deleted_at IS NULL AND p.status = :st', { clinicId, st: ProductStatus.ACTIVE })
            .andWhere('p.name ILIKE :prefix', { prefix: `${word}%` })
            .take(5)
            .getMany();
          for (const p of byName) if (!found.has(p.id)) found.set(p.id, { p, exact: false, generic: false });
        }
      }
      const entries = [...found.values()];
      const lots = entries.length
        ? await this.dataSource
            .getRepository(PharmacyLotEntity)
            .createQueryBuilder('l')
            .where('l.product_id IN (:...ids) AND l.clinic_id = :clinicId AND l.deleted_at IS NULL', { ids: entries.map((e) => e.p.id), clinicId })
            .andWhere('l.status IN (:...st)', { st: [LotStatus.ACTIVE] })
            .andWhere('(l.expiry_date IS NULL OR l.expiry_date >= CURRENT_DATE)')
            .andWhere('l.quantity - l.reserved_qty > 0')
            .orderBy('l.expiryDate', 'ASC', 'NULLS LAST')
            .getMany()
        : [];
      const prices = await Promise.all(
        entries.map(({ p }) => this.sales.unitPriceFor(clinicId, p, lots.find((l) => l.productId === p.id) ?? null)),
      );
      result.push(
        entries
          .map(({ p, exact, generic }, idx) => {
            const lot = lots.find((l) => l.productId === p.id) ?? null;
            return {
              productId: p.id,
              name: p.name,
              dci: p.dci,
              available: p.totalQuantity - p.reservedQuantity,
              // The price the sale will charge (box PPA when known), 0 = no price set yet
              salePrice: prices[idx],
              isExact: exact,
              isGeneric: generic,
              isPsychotrope: p.isPsychotrope,
              psychotropeList: p.psychotropeList,
              fefoLot: lot ? { id: lot.id, batchNumber: lot.batchNumber, expiryDate: lot.expiryDate, available: lot.quantity - lot.reservedQty } : null,
            };
          })
          .sort((a, b) => Number(b.isExact) - Number(a.isExact) || Number(b.available > 0) - Number(a.available > 0) || Number(b.isGeneric) - Number(a.isGeneric))
          .slice(0, 6),
      );
    }
    return result;
  }

  // ── Access control ──────────────────────────────────────────────────────

  private async logAccess(ctx: PharmacyContext, prescriptionId: string, channel: DispenseChannel) {
    await this.accessLog.save(this.accessLog.create({ clinicId: ctx.clinicId, prescriptionId, channel, userId: ctx.userId }));
  }

  /** The request being dispensed: this pharmacy's, for this prescription, accepted and not dispensed yet. */
  private async lockRequest(manager: EntityManager, ctx: PharmacyContext, dto: DispenseDto): Promise<RxRequestEntity> {
    const r = await manager
      .getRepository(RxRequestEntity)
      .createQueryBuilder('r')
      .setLock('pessimistic_write')
      .where('r.id = :id AND r.clinicId = :clinicId', { id: dto.requestId, clinicId: ctx.clinicId })
      .getOne();
    if (!r || r.prescriptionId !== dto.prescriptionId) throw new BadRequestException('This request does not match the prescription');
    if (!HOLDING_STATUSES.includes(r.status) || r.dispenseId) {
      throw new BadRequestException({ code: 'REQUEST_NOT_READY', message: 'Accept the request before dispensing it' });
    }
    for (const l of dto.lines) {
      if (l.itemId && !r.itemIds.includes(l.itemId)) throw new BadRequestException('A line is not part of this request');
    }
    return r;
  }

  /** Allowed: recent QR scan / search by this pharmacy, an open patient request to it, or an earlier dispense by it. */
  async assertAccess(ctx: PharmacyContext, prescriptionId: string) {
    const recent = await this.accessLog.count({
      where: { clinicId: ctx.clinicId, prescriptionId, createdAt: MoreThan(new Date(Date.now() - ACCESS_WINDOW_MS)) },
    });
    if (recent) return;
    const dispensed = await this.dispenses.count({ where: { clinicId: ctx.clinicId, prescriptionId } });
    if (dispensed) return;
    const requested = await this.dataSource
      .getRepository(RxRequestEntity)
      .count({ where: { clinicId: ctx.clinicId, prescriptionId, status: In(OPEN_STATUSES) } });
    if (requested) return;
    throw new ForbiddenException('Scan the prescription QR code or search the patient first');
  }
}

// ── Pure helpers (unit-tested) ────────────────────────────────────────────

export function normalizeDci(v: string | null | undefined): string {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Is giving `product` for a prescribed line a substitution, and is it allowed?
 * Same catalog medication → not a substitution. Otherwise allowed when the
 * doctor allowed generics and the DCI matches, or with the prescriber's approval.
 */
export function substitutionCheck(
  prescribedMedicationId: string | null | undefined,
  prescribedDci: string | null | undefined,
  isGenericAllowed: boolean,
  product: { medicationId: string | null; dci: string | null },
  reason?: SubstitutionReason | null,
): { isSubstitution: boolean; reason: SubstitutionReason | null; error?: string } {
  if (prescribedMedicationId && product.medicationId === prescribedMedicationId) return { isSubstitution: false, reason: null };
  if (reason === SubstitutionReason.PRESCRIBER_APPROVED) return { isSubstitution: true, reason };
  const sameDci = !!prescribedDci && normalizeDci(prescribedDci) === normalizeDci(product.dci);
  if (!prescribedMedicationId && !prescribedDci) {
    // Free-text prescription line (no catalog link): pharmacist's judgement
    return { isSubstitution: !!reason, reason: reason ?? null };
  }
  if (!sameDci) return { isSubstitution: true, reason: null, error: 'different active ingredient — needs the prescriber’s approval' };
  if (!isGenericAllowed) return { isSubstitution: true, reason: null, error: 'the prescriber did not allow generic substitution' };
  return { isSubstitution: true, reason: reason ?? SubstitutionReason.GENERIC };
}

export function blockReasonFor(
  rx: { status: string; dispensingStatus: string; expiryDate?: Date | string | null },
  verification: { status: string } | null,
): string | null {
  if (rx.status === prescription_status.DRAFT) return 'DRAFT';
  if (rx.status === prescription_status.REVOKED || rx.status === prescription_status.CANCELLED) return 'REVOKED';
  if (rx.expiryDate && isoDate(rx.expiryDate) < todayIso()) return 'EXPIRED';
  if (rx.dispensingStatus === dispensing_status.DISPENSED) return 'ALREADY_DISPENSED';
  if (verification && verification.status === 'INVALID') return 'INVALID_SIGNATURE';
  return null;
}

function isUuid(v: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}
function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function isoDate(v: Date | string): string {
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  return String(v).slice(0, 10);
}
export function doctorName(rx: PrescriptionEntity): string | null {
  const u = (rx.doctor as any)?.user;
  return u ? `Dr ${[u.firstName, u.lastName].filter(Boolean).join(' ')}`.trim() : null;
}
export function rxPatientName(rx: PrescriptionEntity): string | null {
  const p: any = rx.patient;
  if (!p) return null;
  const name = [p.firstName || p.user?.firstName, p.lastName || p.user?.lastName].filter(Boolean).join(' ').trim();
  return name || null;
}
