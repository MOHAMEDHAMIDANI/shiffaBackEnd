import { AvailabilityService } from 'src/working_hours/availability.service';
import { v4 as uuidv4 } from 'uuid';
import * as crypto from 'crypto';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
  OnModuleInit,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { isFullNameQuery, matchesFullName, matchesPhone, phoneKey } from 'src/common/utils/patient-match';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AncillaryOrderEntity } from './entity/ancillary_order.entity';
import { RadiologyOrderDetailEntity } from './entity/radiology_order_detail.entity';
import { RadiologyResultEntity } from './entity/radiology_result.entity';
import { RadiologyResultShareEntity } from './entity/radiology_result_share.entity';
import { LabOrderDetailEntity } from './entity/lab_order_detail.entity';
import { LabResultEntity } from './entity/lab_result.entity';
import { PharmacyOrderDetailEntity } from './entity/pharmacy_order_detail.entity';
import { PatientDocumentRequestEntity } from './entity/patient_document_request.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import {
  ancillary_order_type,
  ancillary_order_status,
  destination_mode,
  order_priority,
  radiology_report_status,
  mwl_sync_status,
  NotificationChannel,
  ParticipantType,
} from 'src/common/enum/all.enum';
import { NOTIFICATION_EVENTS } from 'src/notification/events/notification-events';
import { redoLinks } from './redo-links';
import { facilityRequestRecipients } from './request-recipients';
import { UserEntity } from 'src/user/entity/user.entity';
import { ConversationService } from 'src/chat_message/conversation.service';
import { MessageService } from 'src/chat_message/message.service';
import { VisitEntity } from 'src/visit/entity/visit.entity';
import { DocumentSigningService } from 'src/common/signing/document-signing.service';
import { sanitizeRichHtml } from 'src/common/html/sanitize-rich-html';
import { htmlToPlainText } from 'src/common/pdf/rich-text';
import {
  computeCanonicalHash,
  orderCanonical,
  radiologyReportCanonical,
  signatureState,
} from 'src/common/signing/canonical';

@Injectable()
export class OrdersService implements OnModuleInit {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(AncillaryOrderEntity)
    private readonly orderRepo: Repository<AncillaryOrderEntity>,
    @InjectRepository(RadiologyOrderDetailEntity)
    private readonly radiologyDetailRepo: Repository<RadiologyOrderDetailEntity>,
    @InjectRepository(RadiologyResultEntity)
    private readonly radiologyResultRepo: Repository<RadiologyResultEntity>,
    @InjectRepository(RadiologyResultShareEntity)
    private readonly resultShareRepo: Repository<RadiologyResultShareEntity>,
    @InjectRepository(LabOrderDetailEntity)
    private readonly labDetailRepo: Repository<LabOrderDetailEntity>,
    @InjectRepository(LabResultEntity)
    private readonly labResultRepo: Repository<LabResultEntity>,
    @InjectRepository(PharmacyOrderDetailEntity)
    private readonly pharmacyDetailRepo: Repository<PharmacyOrderDetailEntity>,
    @InjectRepository(PatientDocumentRequestEntity)
    private readonly patientDocRepo: Repository<PatientDocumentRequestEntity>,
    @InjectRepository(PatientEntity)
    private readonly patientRepo: Repository<PatientEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly conversationService: ConversationService,
    private readonly messageService: MessageService,
    private readonly eventEmitter: EventEmitter2,
    private readonly signing: DocumentSigningService,
    private readonly availability: AvailabilityService,
  ) {}

  async onModuleInit() {
    // No-op: accession numbers are now timestamp-based, no counter needed
    this.logger.log('OrdersService initialized');
  }

  // ─── Accession Number ──────────────────────────────────────

  private static accessionSeq = crypto.randomInt(0, 46656);

  private generateAccessionNumber(type: ancillary_order_type): string {
    const prefix =
      {
        [ancillary_order_type.RADIOLOGY]: 'RAD',
        [ancillary_order_type.LAB]: 'LAB',
        [ancillary_order_type.PHARMACY]: 'RX',
        [ancillary_order_type.PHYSIO]: 'PHY',
        [ancillary_order_type.NUTRITION]: 'NUT',
        [ancillary_order_type.PATIENT_DOCUMENT_REQUEST]: 'DOC',
        [ancillary_order_type.OTHER]: 'OTH',
      }[type] || 'ORD';

    // DICOM AccessionNumber (VR SH) is limited to 16 characters; scanners
    // truncate longer values and the study can no longer be matched to its
    // order. Format: PREFIX(<=3) + YY(2) + base36 ms timestamp(8) + counter(3)
    // <= 16. The counter is unique inside this process (46 656 per ms) and
    // starts at a random value so two server instances do not collide;
    // createOrder retries on the rare cross-instance clash.
    const yy = String(new Date().getFullYear() % 100).padStart(2, '0');
    const ts = Date.now().toString(36).toUpperCase().padStart(8, '0');
    OrdersService.accessionSeq = (OrdersService.accessionSeq + 1) % 46656;
    const seq = OrdersService.accessionSeq.toString(36).toUpperCase().padStart(3, '0');
    return `${prefix}${yy}${ts}${seq}`;
  }

  // ─── Create Order ──────────────────────────────────────────

  async createOrder(
    data: Partial<AncillaryOrderEntity>,
    detail?: any,
    /** notifyFacility: false when the performing team itself registers the exam. */
    opts: { notifyFacility?: boolean; skipOpenCheck?: boolean } = {},
  ): Promise<AncillaryOrderEntity> {
    // A request is never sent to a facility that is closed (vacation, suspended…)
    if (
      !opts.skipOpenCheck &&
      data.destinationClinicId &&
      data.destinationMode !== destination_mode.EXTERNAL &&
      data.destinationMode !== destination_mode.PATIENT
    ) {
      const when = data.scheduledFor && new Date(data.scheduledFor) > new Date() ? new Date(data.scheduledFor) : new Date();
      await this.availability.assertOpen({ clinicId: data.destinationClinicId }, when);
    }

    // Generate accession number
    data.accessionNumber = this.generateAccessionNumber(data.type);

    // If scheduled for a future date, set status to SCHEDULED
    if (data.scheduledFor && new Date(data.scheduledFor) > new Date()) {
      data.status = ancillary_order_status.SCHEDULED;
    } else {
      data.status = ancillary_order_status.SUBMITTED;
    }

    // Paper orders (any lab / center, outside Shiffa) carry a random result-deposit token.
    if (
      [destination_mode.EXTERNAL, destination_mode.PATIENT, destination_mode.PAPER_REFERRAL].includes(
        data.destinationMode as destination_mode,
      )
    ) {
      data.externalQrToken = uuidv4();
    }

    // Only radiology orders go to the DICOM modality worklist. The agent only
    // pushes them once the patient is checked in (RECEIVED / IN_PROGRESS).
    data.mwlSyncStatus =
      data.type === ancillary_order_type.RADIOLOGY
        ? mwl_sync_status.PENDING
        : null;

    // Save the main order (retry on an accession-number clash between instances)
    let savedOrder: AncillaryOrderEntity;
    for (let attempt = 0; ; attempt++) {
      try {
        savedOrder = await this.orderRepo.save(this.orderRepo.create(data));
        break;
      } catch (e: any) {
        if (e?.code === '23505' && /accession/i.test(e?.detail ?? e?.message ?? '') && attempt < 3) {
          data.accessionNumber = this.generateAccessionNumber(data.type);
          continue;
        }
        throw e;
      }
    }

    // Save the type-specific detail record
    if (detail) {
      await this.saveOrderDetail(savedOrder.id, savedOrder.type, detail);
    }

    if (savedOrder.type === ancillary_order_type.PATIENT_DOCUMENT_REQUEST) {
      await this.notifyPatientViaChat(savedOrder, detail);
    }

    // Fire notification based on destination
    if (opts.notifyFacility !== false) {
      this.emitOrderNotification(savedOrder).catch((e) =>
        this.logger.error(`Notification of order ${savedOrder.accessionNumber} failed: ${e?.message}`),
      );
    }

    // Paper lab / imaging order: the patient is offered nearby facilities (order_place module).
    // A redo is done where the exam was done.
    if (
      !savedOrder.repeatOfOrderId &&
      [ancillary_order_type.LAB, ancillary_order_type.RADIOLOGY].includes(savedOrder.type) &&
      [destination_mode.EXTERNAL, destination_mode.PATIENT, destination_mode.PAPER_REFERRAL].includes(
        savedOrder.destinationMode as destination_mode,
      )
    ) {
      this.eventEmitter.emit('order.paper-created', { orderId: savedOrder.id });
    }

    this.logger.log(
      `Order ${savedOrder.accessionNumber} created (type=${savedOrder.type}, dest=${savedOrder.destinationMode})`,
    );

    return this.findOrderById(savedOrder.id);
  }

  private async saveOrderDetail(
    orderId: string,
    type: ancillary_order_type,
    detail: any,
  ): Promise<void> {
    detail.orderId = orderId;

    switch (type) {
      case ancillary_order_type.RADIOLOGY:
        await this.radiologyDetailRepo.save(
          this.radiologyDetailRepo.create(detail),
        );
        break;
      case ancillary_order_type.LAB:
        await this.labDetailRepo.save(this.labDetailRepo.create(detail));
        break;
      case ancillary_order_type.PHARMACY:
        await this.pharmacyDetailRepo.save(
          this.pharmacyDetailRepo.create(detail),
        );
        break;
      case ancillary_order_type.PATIENT_DOCUMENT_REQUEST:
        await this.patientDocRepo.save(this.patientDocRepo.create(detail));
        break;
      default:
        this.logger.warn(`No detail handler for order type: ${type}`);
    }
  }

  // ─── Read Orders ───────────────────────────────────────────

  private getLookupWhereConditions(identifier: string): any[] {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        identifier,
      );
    const conditions: any[] = [
      { accessionNumber: identifier },
      { externalQrToken: identifier },
      { qrToken: identifier },
    ];
    if (isUuid) {
      conditions.push({ id: identifier });
    }
    return conditions;
  }

  async findOrderById(id: string): Promise<AncillaryOrderEntity> {
    const order = await this.orderRepo.findOne({
      where: this.getLookupWhereConditions(id),
      relations: [
        'patient',
        'requester',
        'visit',
        'visit.clinic',
        'visit.branch',
      ],
    });
    if (!order) throw new NotFoundException(`Order ${id} not found`);
    return order;
  }

  async findOrderWithDetail(
    id: string,
  ): Promise<{ order: AncillaryOrderEntity; detail: any }> {
    const order = await this.orderRepo.findOne({
      where: this.getLookupWhereConditions(id),
      relations: [
        'patient',
        'requester',
        'visit',
        'visit.clinic',
        'visit.branch',
      ],
    });
    if (!order) throw new NotFoundException(`Order ${id} not found`);

    let detail: any = null;
    if (order.type === ancillary_order_type.RADIOLOGY) {
      detail = await this.radiologyDetailRepo.findOne({
        where: { orderId: order.id },
      });
    } else if (order.type === ancillary_order_type.LAB) {
      detail = await this.labDetailRepo.findOne({
        where: { orderId: order.id },
      });
    } else if (order.type === ancillary_order_type.PHARMACY) {
      detail = await this.pharmacyDetailRepo.findOne({
        where: { orderId: order.id },
      });
    }

    return { order, detail };
  }

  async updateOrder(
    id: string,
    orderData: any,
    detailData?: any,
  ): Promise<AncillaryOrderEntity> {
    const before = await this.findOrderWithDetail(id);
    const hashBefore = computeCanonicalHash(orderCanonical(before.order, before.detail));
    const order = await this.orderRepo.findOne({ where: { id } });
    if (!order) throw new NotFoundException(`Order ${id} not found`);
    // Signature fields can only change through signOrder().
    for (const k of ['signedAt', 'signedByDoctorId', 'canonicalHash', 'docSignature', 'signatureLegacy']) {
      delete orderData?.[k];
    }
    Object.assign(order, orderData);
    await this.orderRepo.save(order);

    if (detailData) {
      if (order.type === ancillary_order_type.RADIOLOGY) {
        const detail = await this.radiologyDetailRepo.findOne({
          where: { orderId: order.id },
        });
        if (detail) {
          Object.assign(detail, detailData);
          await this.radiologyDetailRepo.save(detail);
        }
      } else if (order.type === ancillary_order_type.LAB) {
        const detail = await this.labDetailRepo.findOne({
          where: { orderId: order.id },
        });
        if (detail) {
          Object.assign(detail, detailData);
          await this.labDetailRepo.save(detail);
        }
      } else if (order.type === ancillary_order_type.PATIENT_DOCUMENT_REQUEST) {
        const detail = await this.patientDocRepo.findOne({
          where: { orderId: order.id },
        });
        if (detail) {
          Object.assign(detail, detailData);
          await this.patientDocRepo.save(detail);
        }
      }
    }

    // Edited after signing -> drop the stale signature (and its QR).
    if (order.signedAt || order.signatureLegacy) {
      const after = await this.findOrderWithDetail(id);
      const payload = orderCanonical(after.order, after.detail);
      const sig = {
        signedAt: order.signedAt,
        signedByDoctorId: order.signedByDoctorId,
        canonicalHash: order.canonicalHash,
        docSignature: order.docSignature,
        signatureLegacy: order.signatureLegacy,
      };
      if (this.signing.invalidateIfChanged(sig, payload, hashBefore !== computeCanonicalHash(payload))) {
        await this.orderRepo.update(id, sig);
        Object.assign(order, sig);
      }
    }
    return order;
  }

  // --- Digital signature -----------------------------------------------

  /** Sign an order. Only the requesting doctor can sign it. */
  async signOrder(id: string, userId: string): Promise<AncillaryOrderEntity> {
    const { order, detail } = await this.findOrderWithDetail(id);
    if (order.requesterId !== userId) {
      throw new ForbiddenException('Only the requesting doctor can sign this order');
    }
    if (order.status === ancillary_order_status.CANCELLED) {
      throw new BadRequestException('Cannot sign a cancelled order');
    }
    if (order.type === ancillary_order_type.PATIENT_DOCUMENT_REQUEST) {
      throw new BadRequestException('Document requests are not signed');
    }
    const payload = orderCanonical(order, detail);
    if (signatureState(order, payload) === 'SIGNED') {
      throw new BadRequestException('Order is already signed');
    }
    const doctorId = await this.signing.resolveDoctorIdForUser(userId);
    if (!doctorId) throw new ForbiddenException('Only a doctor can sign this order');
    const fields = await this.signing.sign(doctorId, payload);
    await this.orderRepo.update(order.id, fields);
    return Object.assign(order, fields, { detail });
  }

  /** Signature check for the public verify page. */
  async verifyOrderSignature(order: AncillaryOrderEntity, detail: any) {
    return this.signing.verify(order, orderCanonical(order, detail));
  }

  // --- Live preview (nothing is saved) ---------------------------------

  /**
   * In-memory order (+ detail) for the live preview of the order form.
   * With `orderId`, starts from the saved order and applies the edits.
   */
  async buildOrderPreview(
    body: any,
    userId: string,
  ): Promise<{ order: AncillaryOrderEntity; detail: any }> {
    const pick = (o: any, keys: string[]) =>
      Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));
    const orderFields = pick(body, ['priority', 'clinicalIndication', 'specialInstructions', 'isStat', 'scheduledFor']);
    const detailFields = pick(body?.detail || {}, [
      'modality', 'bodyRegion', 'clinicalHistorySummary', 'contrastAllergiesChecked',
      'pregnancyChecked', 'requestedTests', 'requestTitle', 'instructions', 'dueDate',
    ]);

    if (body?.orderId) {
      const saved = await this.findOrderWithDetail(body.orderId);
      Object.assign(saved.order, orderFields);
      return { order: saved.order, detail: { ...(saved.detail || {}), ...detailFields } };
    }

    if (!body?.patientId) throw new BadRequestException('patientId is required');
    const type = body.type as ancillary_order_type;
    if (!Object.values(ancillary_order_type).includes(type)) {
      throw new BadRequestException('Invalid order type');
    }
    const [patient, requester, visit] = await Promise.all([
      this.patientRepo.findOne({ where: { id: body.patientId } }),
      this.userRepo.findOne({ where: { id: userId } }),
      body.visitId
        ? this.orderRepo.manager.getRepository(VisitEntity).findOne({
            where: { id: body.visitId },
            relations: ['clinic', 'branch'],
          })
        : null,
    ]);
    const order = this.orderRepo.create({
      type,
      patientId: body.patientId,
      visitId: body.visitId ?? null,
      requesterId: userId,
      accessionNumber: 'APERÇU',
      ...orderFields,
    });
    Object.assign(order, {
      patient: patient ?? undefined,
      requester: requester ?? undefined,
      visit: visit ?? undefined,
      createdAt: new Date(),
    });
    return { order, detail: detailFields };
  }

  async deleteOrder(id: string): Promise<void> {
    const order = await this.orderRepo.findOne({ where: { id } });
    if (!order) return;
    if (order.type === ancillary_order_type.RADIOLOGY) {
      await this.radiologyDetailRepo.delete({ orderId: id });
    } else if (order.type === ancillary_order_type.LAB) {
      await this.labDetailRepo.delete({ orderId: id });
    } else if (order.type === ancillary_order_type.PATIENT_DOCUMENT_REQUEST) {
      await this.patientDocRepo.delete({ orderId: id });
    }
    await this.orderRepo.delete(id);
  }

  async getOrdersForVisit(visitId: string): Promise<AncillaryOrderEntity[]> {
    const orders = await this.orderRepo.find({
      where: { visitId },
      relations: ['patient', 'requester'],
      order: { createdAt: 'DESC' },
    });

    // Populate type-specific detail records
    for (const order of orders) {
      if (order.type === ancillary_order_type.PATIENT_DOCUMENT_REQUEST) {
        order['detail'] = await this.patientDocRepo.findOne({
          where: { orderId: order.id },
        });
      } else if (order.type === ancillary_order_type.RADIOLOGY) {
        order['detail'] = await this.radiologyDetailRepo.findOne({
          where: { orderId: order.id },
        });
      } else if (order.type === ancillary_order_type.LAB) {
        order['detail'] = await this.labDetailRepo.findOne({
          where: { orderId: order.id },
        });
      }
    }
    return orders;
  }

  async getOrdersForPatient(
    patientId?: string,
    type?: ancillary_order_type,
    branchId?: string,
    clinicId?: string,
    userId?: string,
  ): Promise<AncillaryOrderEntity[]> {
    const qb = this.orderRepo
      .createQueryBuilder('order')
      .leftJoinAndSelect('order.requester', 'requester')
      .leftJoinAndSelect('order.visit', 'visit');

    if (patientId && userId) {
      qb.where(
        '(order.patientId = :patientId OR visit.patientId = :patientId OR order.patientId = :userId)',
        { patientId, userId },
      );
    } else if (patientId) {
      qb.where(
        '(order.patientId = :patientId OR visit.patientId = :patientId)',
        { patientId },
      );
    } else if (userId) {
      qb.where('order.patientId = :userId', { userId });
    }

    if (type) {
      qb.andWhere('order.type = :type', { type });
    }

    if (branchId && clinicId) {
      qb.andWhere(
        '(order.branchId = :branchId OR visit.branchId = :branchId OR (order.clinicId = :clinicId AND order.branchId IS NULL))',
        { branchId, clinicId },
      );
    } else if (branchId) {
      qb.andWhere(
        '(order.branchId = :branchId OR visit.branchId = :branchId OR order.branchId IS NULL)',
        { branchId },
      );
    } else if (clinicId) {
      qb.andWhere('(order.clinicId = :clinicId OR visit.clinicId = :clinicId)', {
        clinicId,
      });
    }

    qb.orderBy('order.createdAt', 'DESC');
    const orders = await qb.getMany();

    // Populate details for PATIENT_DOCUMENT_REQUEST, RADIOLOGY, LAB, and PHARMACY
    for (const order of orders) {
      if (order.type === ancillary_order_type.PATIENT_DOCUMENT_REQUEST) {
        order['detail'] = await this.patientDocRepo.findOne({
          where: { orderId: order.id },
        });
      } else if (order.type === ancillary_order_type.RADIOLOGY) {
        order['detail'] = await this.radiologyDetailRepo.findOne({
          where: { orderId: order.id },
        });
      } else if (order.type === ancillary_order_type.LAB) {
        order['detail'] = await this.labDetailRepo.findOne({
          where: { orderId: order.id },
        });
        // Once a laboratory has taken the request (its own test lines exist), the lab owns
        // what is run: the prescriber sees it read-only and follows it in the lab result.
        const [lab] = await this.orderRepo.query(
          `SELECT count(*)::int AS n,
                  coalesce(json_agg(json_build_object('testName', t.name_fr, 'code', t.code, 'status', i.status) ORDER BY i.sort)
                    FILTER (WHERE i.status <> 'CANCELLED'), '[]') AS items
             FROM lab_order_item i JOIN lab_test t ON t.id = i.test_id
            WHERE i.order_id = $1`,
          [order.id],
        );
        order['labManaged'] = (lab?.n ?? 0) > 0;
        order['labItems'] = lab?.items ?? [];
      } else if (order.type === ancillary_order_type.PHARMACY) {
        order['detail'] = await this.pharmacyDetailRepo.findOne({
          where: { orderId: order.id },
        });
      }
    }
    // Where it is done and whether a signed report exists (patient "My exams" results tab).
    const ids = orders.filter((o) => o.type === ancillary_order_type.RADIOLOGY || o.type === ancillary_order_type.LAB).map((o) => o.id);
    if (ids.length) {
      const rows: Array<{ id: string; place: string | null; report_status: string | null; finalized_at: Date | null; external: number }> =
        await this.orderRepo.query(
          `SELECT o.id, dc.name AS place,
                  rr.report_status AS report_status, rr.finalized_at,
                  (SELECT count(*)::int FROM external_result_submission s WHERE s.order_id = o.id) AS external
             FROM ancillary_order o
             LEFT JOIN clinic dc ON dc.id = o.destination_clinic_id
             LEFT JOIN radiology_result rr ON rr.order_id = o.id AND rr.parent_result_id IS NULL
            WHERE o.id = ANY($1::uuid[])`,
          [ids],
        );
      const byId = new Map(rows.map((r) => [r.id, r]));
      for (const o of orders) {
        const r = byId.get(o.id);
        if (!r) continue;
        o['destinationName'] = r.place;
        o['reportStatus'] = r.report_status;
        o['reportFinalizedAt'] = r.finalized_at;
        o['externalResults'] = r.external;
      }
      // Redone exams point at each other. Replaced or waiting images and the staff's reason are not for this list.
      const redo = await redoLinks(this.orderRepo.manager, ids);
      for (const o of orders) {
        const r = redo.get(o.id);
        delete o.repeatReason;
        if (r?.redoOf || r?.redoneBy) {
          o['redo'] = { redoOf: r.redoOf ? { ...r.redoOf, reason: null } : null, redoneBy: r.redoneBy };
        }
      }
    }
    return orders;
  }

  async getOrdersForUserPatient(
    userId: string,
    type?: ancillary_order_type,
    branchId?: string,
    clinicId?: string,
    actingPatientId?: string,
  ): Promise<AncillaryOrderEntity[]> {
    // Resolve the patient entity from the user ID, or the family member the
    // caller acts for (already authorised by ActingPatientGuard).
    const patient = await this.patientRepo.findOne({
      where: actingPatientId ? { id: actingPatientId } : { userId },
      select: ['id', 'userId'],
    });
    return this.getOrdersForPatient(
      patient?.id,
      type,
      branchId,
      clinicId,
      actingPatientId ? (patient?.userId ?? undefined) : userId,
    );
  }

  async getOrdersForRequester(
    requesterId: string,
  ): Promise<AncillaryOrderEntity[]> {
    return this.orderRepo.find({
      where: { requesterId },
      relations: ['patient'],
      order: { createdAt: 'DESC' },
    });
  }

  async getOrdersForDestinationClinic(
    destinationClinicId: string,
    status?: ancillary_order_status,
    type?: ancillary_order_type,
  ): Promise<AncillaryOrderEntity[]> {
    const where: any = { destinationClinicId };
    if (status) where.status = status;
    if (type) where.type = type;

    const orders = await this.orderRepo.find({
      // A clinic's own imaging request may carry only the clinic, without a destination.
      where:
        type === ancillary_order_type.RADIOLOGY
          ? [
              where,
              {
                clinicId: destinationClinicId,
                destinationClinicId: IsNull(),
                destinationMode: destination_mode.INTERNAL,
                type,
                ...(status ? { status } : {}),
              },
            ]
          : where,
      relations: ['patient', 'requester'],
      order: { createdAt: 'DESC' },
    });

    await this.hydrateOrders(orders);
    return orders;
  }

  /**
   * Attaches `detail` (type-specific) and, for radiology orders, `result`:
   * a summary of the original report (status, findings, critical flag,
   * radiologist name, images) used by the RIS worklist / reports pages.
   * Batched: 3 queries whatever the number of orders.
   */
  private async hydrateOrders(orders: AncillaryOrderEntity[]): Promise<void> {
    const radIds = orders.filter((o) => o.type === ancillary_order_type.RADIOLOGY).map((o) => o.id);
    const labIds = orders.filter((o) => o.type === ancillary_order_type.LAB).map((o) => o.id);
    const [radDetails, labDetails, results, redo] = await Promise.all([
      radIds.length ? this.radiologyDetailRepo.find({ where: { orderId: In(radIds) } }) : [],
      labIds.length ? this.labDetailRepo.find({ where: { orderId: In(labIds) } }) : [],
      radIds.length
        ? this.radiologyResultRepo.find({
            where: { orderId: In(radIds), parentResultId: IsNull() },
            relations: ['radiologist'],
          })
        : [],
      redoLinks(this.orderRepo.manager, radIds),
    ]);
    const radMap = new Map<string, RadiologyOrderDetailEntity>(
      (radDetails as RadiologyOrderDetailEntity[]).map((d) => [d.orderId, d] as const),
    );
    const labMap = new Map<string, LabOrderDetailEntity>(
      (labDetails as LabOrderDetailEntity[]).map((d) => [d.orderId, d] as const),
    );
    const resMap = new Map<string, RadiologyResultEntity>(
      (results as RadiologyResultEntity[]).map((r) => [r.orderId, r] as const),
    );
    for (const order of orders) {
      if (order.type === ancillary_order_type.RADIOLOGY) {
        order['detail'] = radMap.get(order.id) ?? null;
        order['redo'] = redo.get(order.id) ?? null;
        const r = resMap.get(order.id);
        order['result'] = r
          ? {
              id: r.id,
              reportStatus: r.reportStatus,
              findings: r.findings,
              impression: r.impression,
              isCritical: r.isCritical,
              finalizedAt: r.finalizedAt,
              resultDocumentId: r.resultDocumentId,
              dicomStudyInstanceUid: r.dicomStudyInstanceUid,
              radiologistName: r.radiologist
                ? [r.radiologist.firstName, r.radiologist.lastName].filter(Boolean).join(' ')
                : null,
            }
          : null;
      } else if (order.type === ancillary_order_type.LAB) {
        order['detail'] = labMap.get(order.id) ?? null;
      }
    }
  }

  // ─── Update Order Status ───────────────────────────────────

  private static readonly VALID_TRANSITIONS: Record<
    ancillary_order_status,
    ancillary_order_status[]
  > = {
    [ancillary_order_status.DRAFT]: [
      ancillary_order_status.SUBMITTED,
      ancillary_order_status.SCHEDULED,
      ancillary_order_status.CANCELLED,
    ],
    [ancillary_order_status.SCHEDULED]: [
      ancillary_order_status.SUBMITTED,
      // Patient arrives for a booked exam: check-in directly.
      ancillary_order_status.RECEIVED,
      ancillary_order_status.CANCELLED,
    ],
    [ancillary_order_status.SUBMITTED]: [
      ancillary_order_status.SCHEDULED,
      ancillary_order_status.RECEIVED,
      ancillary_order_status.REJECTED,
      ancillary_order_status.CANCELLED,
    ],
    [ancillary_order_status.RECEIVED]: [
      ancillary_order_status.IN_PROGRESS,
      ancillary_order_status.REJECTED,
      ancillary_order_status.CANCELLED,
    ],
    [ancillary_order_status.IN_PROGRESS]: [
      ancillary_order_status.RESULT_READY,
      ancillary_order_status.CANCELLED,
    ],
    [ancillary_order_status.RESULT_READY]: [
      ancillary_order_status.COMPLETED,
      ancillary_order_status.IN_PROGRESS,
    ],
    [ancillary_order_status.COMPLETED]: [],
    [ancillary_order_status.REJECTED]: [],
    [ancillary_order_status.CANCELLED]: [],
  };

  async updateOrderStatus(
    orderId: string,
    newStatus: ancillary_order_status,
    updatedById: string,
    reason?: string,
    scheduledFor?: string,
  ): Promise<AncillaryOrderEntity> {
    const order = await this.findOrderById(orderId);
    const currentStatus = order.status;

    if (currentStatus === newStatus) {
      return order; // Idempotent success
    }

    // A radiology order is completed by signing its report (finalizeResult),
    // never by a bare status change: otherwise nothing is locked or delivered.
    if (
      order.type === ancillary_order_type.RADIOLOGY &&
      newStatus === ancillary_order_status.COMPLETED
    ) {
      throw new BadRequestException(
        'A radiology order is completed by signing its report.',
      );
    }

    // Validate transition
    const allowed = OrdersService.VALID_TRANSITIONS[currentStatus] || [];
    if (!allowed.includes(newStatus)) {
      throw new BadRequestException(
        `Cannot transition from ${currentStatus} to ${newStatus}`,
      );
    }

    order.status = newStatus;

    // Save the appointment datetime when scheduling
    if (newStatus === ancillary_order_status.SCHEDULED && scheduledFor) {
      order.scheduledFor = new Date(scheduledFor);
    }

    if (newStatus === ancillary_order_status.CANCELLED) {
      order.cancelledById = updatedById;
      order.cancellationReason = reason || null;
    }

    const saved = await this.orderRepo.save(order);

    if (saved.type === ancillary_order_type.RADIOLOGY) {
      await this.syncMwlWithStatus(saved.id, newStatus);
    }

    if (
      saved.type === ancillary_order_type.PATIENT_DOCUMENT_REQUEST &&
      newStatus === ancillary_order_status.RESULT_READY
    ) {
      const docDetail = await this.patientDocRepo.findOne({
        where: { orderId: saved.id },
      });
      await this.notifyDoctorViaChat(saved, docDetail);
    }

    // Fire status-change notifications
    this.emitStatusChangeNotification(saved, currentStatus);

    return saved;
  }

  /**
   * Keeps the scanner worklist (MWL) in step with the order:
   *  - check-in (RECEIVED) / IN_PROGRESS: entry must exist -> PENDING unless already SYNCED
   *  - cancelled / rejected / completed: an existing entry must be deleted
   */
  private async syncMwlWithStatus(
    orderId: string,
    status: ancillary_order_status,
  ): Promise<void> {
    // Best effort: the worklist must never block check-in, a result or a signature.
    try {
      if (
        status === ancillary_order_status.RECEIVED ||
        status === ancillary_order_status.IN_PROGRESS
      ) {
        await this.orderRepo.query(
          `UPDATE ancillary_order SET mwl_sync_status = 'PENDING', mwl_retry_count = 0
           WHERE id = $1 AND (mwl_sync_status IS NULL OR mwl_sync_status IN ('REMOVED','REMOVE_PENDING'))`,
          [orderId],
        );
      } else if (
        status === ancillary_order_status.CANCELLED ||
        status === ancillary_order_status.REJECTED ||
        status === ancillary_order_status.COMPLETED
      ) {
        // (no explicit enum cast: the column type name changed between migrations)
        await this.orderRepo.query(
          `UPDATE ancillary_order SET mwl_sync_status = 'REMOVE_PENDING'
           WHERE id = $1 AND mwl_sync_status = 'SYNCED'`,
          [orderId],
        );
        await this.orderRepo.query(
          `UPDATE ancillary_order SET mwl_sync_status = NULL
           WHERE id = $1 AND mwl_sync_status IN ('PENDING','FAILED')`,
          [orderId],
        );
      }
    } catch (e: any) {
      this.logger.warn(`MWL sync for order ${orderId} skipped: ${e?.message}`);
    }
  }

  async acknowledgeResult(
    orderId: string,
    doctorId: string,
  ): Promise<AncillaryOrderEntity> {
    const order = await this.findOrderById(orderId);

    if (order.status !== ancillary_order_status.RESULT_READY) {
      throw new BadRequestException(
        `Order is not in RESULT_READY status (current: ${order.status})`,
      );
    }

    order.status = ancillary_order_status.COMPLETED;
    order.resultAcknowledgedAt = new Date();
    return this.orderRepo.save(order);
  }

  // ─── Radiology Results ─────────────────────────────────────

  /** Fields a client may write on a radiology report. Everything else is server-controlled. */
  private static readonly REPORT_WRITABLE_FIELDS = [
    'reportHtml',
    'findings',
    'impression',
    'recommendations',
    'isCritical',
    'criticalFindingNote',
    'technicianId',
    'dicomSeriesCount',
    'dicomImageCount',
  ] as const;

  private pickReportFields(data: any): Partial<RadiologyResultEntity> {
    const out: any = {};
    for (const k of OrdersService.REPORT_WRITABLE_FIELDS) {
      if (data && data[k] !== undefined) out[k] = data[k];
    }
    if (out.reportHtml !== undefined) {
      try {
        out.reportHtml = sanitizeRichHtml(out.reportHtml) || null;
      } catch (e: any) {
        throw new BadRequestException(e.message);
      }
      // Plain-text copy for lists, notifications and older clients.
      out.findings = out.reportHtml ? htmlToPlainText(out.reportHtml).trim() : out.findings ?? null;
    }
    return out;
  }

  /** Loads the order + radiology detail a report signature covers. */
  private async signingContext(orderId: string) {
    const order = await this.orderRepo.findOne({ where: { id: orderId } });
    const detail = await this.radiologyDetailRepo.findOne({ where: { orderId } });
    return { order, detail };
  }

  private static newQrToken(): string {
    return crypto.randomBytes(16).toString('hex');
  }

  /** The original (non-addendum) report row of an order. */
  private findOriginalResult(orderId: string) {
    return this.radiologyResultRepo.findOne({
      where: { orderId, parentResultId: IsNull() },
    });
  }

  /**
   * Save (create or update) the draft report of a radiology order.
   * A FINAL report is immutable: changes go through an addendum.
   */
  async submitRadiologyResult(
    orderId: string,
    data: any,
    authorId?: string,
  ): Promise<RadiologyResultEntity> {
    const order = await this.findOrderById(orderId);
    if (order.type !== ancillary_order_type.RADIOLOGY) {
      throw new BadRequestException('Order is not a radiology order');
    }
    if (
      order.status === ancillary_order_status.CANCELLED ||
      order.status === ancillary_order_status.REJECTED
    ) {
      throw new BadRequestException(`Order is ${order.status}`);
    }

    const fields = this.pickReportFields(data);
    const existing = await this.findOriginalResult(orderId);
    let saved: RadiologyResultEntity;
    if (existing) {
      if (existing.reportStatus === radiology_report_status.FINAL) {
        throw new ConflictException(
          'This report is already finalized. Create an addendum instead.',
        );
      }
      Object.assign(existing, fields);
      if (authorId) existing.radiologistId = authorId;
      saved = await this.radiologyResultRepo.save(existing);
    } else {
      saved = await this.radiologyResultRepo.save(
        this.radiologyResultRepo.create({
          ...fields,
          orderId,
          radiologistId: authorId ?? null,
          reportStatus: radiology_report_status.DRAFT,
        }),
      );
    }

    // Writing a report means the exam is done, unless it is being redone (draft autosaved
    // from a reading room still open): then the new images are awaited.
    if (order.status === ancillary_order_status.IN_PROGRESS && !(await this.awaitsRedoImages(saved))) {
      await this.updateOrderStatus(
        orderId,
        ancillary_order_status.RESULT_READY,
        authorId ?? order.requesterId,
      );
    }

    // Critical findings are announced through notifyCriticalFinding() only,
    // so the referring doctor gets exactly one alert.
    return saved;
  }

  /** Its images were replaced by a redo and the new ones are not there yet. */
  private async awaitsRedoImages(result: RadiologyResultEntity): Promise<boolean> {
    if (result.resultDocumentId || result.dicomStudyInstanceUid) return false;
    const [row] = await this.orderRepo.query(
      `SELECT 1 FROM imaging_study WHERE order_id = $1 AND superseded_at IS NOT NULL LIMIT 1`,
      [result.orderId],
    );
    return !!row;
  }

  /**
   * Order whose SIGNED radiology report goes with a publicly shared document
   * (the images or the report itself), for a share link that is still valid.
   */
  async findOrderOfPublicDocument(token: string): Promise<string | null> {
    if (!token || token.length > 64) return null;
    const rows = await this.orderRepo
      .query(
        `SELECT r.order_id
           FROM medical_document d
           JOIN radiology_result r
             ON r.result_document_id = d.id
             OR r.order_id IN (SELECT s.order_id FROM imaging_study s WHERE s.document_id = d.id AND s.order_id IS NOT NULL
                               AND s.superseded_at IS NULL AND s.review_state IS DISTINCT FROM 'PENDING')
          WHERE d.public_token = $1
            AND d."isArchived" = false
            AND ((d.public_token_expires_at IS NOT NULL AND d.public_token_expires_at > now())
                 OR (d.public_token_expires_at IS NULL AND d."securityLevel" = 'PUBLIC'))
            AND r.report_status IN ('FINAL', 'ADDENDUM')
          ORDER BY r.version DESC
          LIMIT 1`,
        [token],
      )
      .catch((e: any) => {
        this.logger.warn(`public report lookup failed: ${e?.message}`);
        return [];
      });
    return rows?.[0]?.order_id ?? null;
  }

  // ─── Radiology requests: any center can find & take over ──────

  /**
   * A doctor's radiology request is not bound to the center it was sent to:
   * the patient may go wherever he wants. These can move to another center
   * while nobody has started them. Orders a center created itself (walk-in,
   * own device, a paper prescription it typed in) never move.
   */
  private static readonly MOVABLE_MODES = ['PATIENT', 'EXTERNAL', 'SHIFFA_RADIOLOGY'];

  /**
   * Radiology reception looks for a patient's open requests, from any doctor:
   *  - by the code on the paper (accession number or QR), or
   *  - by the patient: phone number, or full name (2+ words, all must match),
   *    optionally narrowed by date of birth / national ID.
   * Names and phones are encrypted: SQL narrows to open requests, the match
   * is done after decryption. Returns only what reception needs.
   */
  async findMovableRadiologyRequests(
    facilityId: string,
    q: { code?: string; phone?: string; name?: string; civilId?: string; birthDate?: string },
  ) {
    const code = String(q.code || '').trim();
    const phone = String(q.phone || '');
    const name = String(q.name || '').trim();
    const civilId = String(q.civilId || '').trim();
    const birth = String(q.birthDate || '').trim();
    const where: string[] = [
      `o.type = 'RADIOLOGY'`,
      `o.status IN ('SUBMITTED', 'SCHEDULED')`,
      `o.destination_mode::text = ANY($1)`,
      `o.created_at > now() - interval '180 days'`,
    ];
    const params: any[] = [OrdersService.MOVABLE_MODES];
    let match: ((p: any) => boolean) | null = null;
    if (code) {
      if (code.length > 100) throw new BadRequestException('Invalid code');
      params.push(code);
      where.push(`(upper(o.accession_number) = upper($2) OR lower(o.external_qr_token) = lower($2) OR lower(o.qr_token) = lower($2))`);
    } else {
      const byPhone = phoneKey(phone).length >= 8;
      const byName = isFullNameQuery(name);
      const byCivil = civilId.length >= 6;
      if (!byPhone && !byName && !byCivil) {
        throw new BadRequestException('Give the code on the request, the patient phone number, or the patient full name');
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(birth)) {
        params.push(birth);
        where.push(`p."dateOfBirth"::date = $${params.length}::date`);
      }
      if (byCivil) {
        params.push(civilId);
        where.push(`p."civilId" = $${params.length}`);
      }
      match = (p: any) =>
        (!byPhone || matchesPhone(phone, p?.phoneNumber)) && (!byName || matchesFullName(name, p?.firstName, p?.lastName));
    }

    const raw = await this.orderRepo.query(
      `SELECT o.id, o.accession_number AS "accessionNumber", o.status, o.priority, o.created_at AS "createdAt",
              o.scheduled_for AS "scheduledFor", o.destination_mode AS "destinationMode",
              o.destination_clinic_id AS "destinationClinicId", o.clinical_indication AS "clinicalIndication",
              o.patient_id AS "patientId",
              u."firstName" AS "doctorFirstName", u."lastName" AS "doctorLastName",
              oc.name AS "orderingFacility", dc.name AS "destinationFacility",
              d.modality, d.body_region AS "bodyRegion"
         FROM ancillary_order o
         JOIN patient p ON p.id = o.patient_id
         LEFT JOIN "user" u ON u.id = o.requester_id
         LEFT JOIN clinic oc ON oc.id = COALESCE(o.ordering_clinic_id, o.clinic_id)
         LEFT JOIN clinic dc ON dc.id = o.destination_clinic_id
         LEFT JOIN radiology_order_detail d ON d.order_id = o.id
        WHERE ${where.join(' AND ')}
        ORDER BY o.created_at DESC
        LIMIT ${code ? 200 : 3000}`,
      params,
    );
    // Decrypted patients (names, phone), matched in the app
    const patientIds = [...new Set(raw.map((r: any) => r.patientId))] as string[];
    const patients = patientIds.length ? await this.patientRepo.find({ where: { id: In(patientIds) } }) : [];
    const byId = new Map(patients.map((p) => [p.id, p]));
    const rows = raw
      .filter((r: any) => !match || match(byId.get(r.patientId)))
      .slice(0, 20)
      .map((r: any) => {
        const p: any = byId.get(r.patientId) || {};
        return { ...r, patientFirstName: p.firstName, patientLastName: p.lastName, patientBirthDate: p.dateOfBirth };
      });
    return rows.map((r: any) => ({
      id: r.id,
      accessionNumber: r.accessionNumber,
      status: r.status,
      priority: r.priority,
      createdAt: r.createdAt,
      scheduledFor: r.scheduledFor,
      clinicalIndication: r.clinicalIndication,
      exam: { modality: r.modality, bodyRegion: r.bodyRegion },
      patient: {
        id: r.patientId,
        firstName: r.patientFirstName,
        lastName: r.patientLastName,
        birthYear: r.patientBirthDate ? new Date(r.patientBirthDate).getFullYear() : null,
      },
      requestingDoctor: [r.doctorFirstName, r.doctorLastName].filter(Boolean).join(' ') || null,
      orderingFacility: r.orderingFacility,
      /** where it was sent (null = given to the patient / on paper) */
      sentTo: r.destinationFacility,
      alreadyHere: r.destinationClinicId === facilityId,
    }));
  }

  /**
   * This center takes the request over. Refused once another center has
   * started it. A booking elsewhere is released; the requesting doctor (and
   * the center it was sent to) are told. The report later reaches the doctor
   * on this same order, as usual.
   */
  async takeOverRadiologyRequest(orderId: string, facilityId: string, userId: string) {
    const order = await this.orderRepo.findOne({ where: { id: orderId } });
    if (!order || order.type !== ancillary_order_type.RADIOLOGY) throw new NotFoundException('Request not found');
    if (!OrdersService.MOVABLE_MODES.includes(order.destinationMode as string)) {
      throw new BadRequestException('This exam belongs to the center that created it');
    }
    if (order.destinationClinicId === facilityId) return order;
    if (![ancillary_order_status.SUBMITTED, ancillary_order_status.SCHEDULED].includes(order.status)) {
      throw new BadRequestException('Another center has already started this exam');
    }
    const previousCenterId = order.destinationClinicId;

    await this.orderRepo.update(order.id, {
      destinationClinicId: facilityId,
      destinationMode: destination_mode.SHIFFA_RADIOLOGY,
      status: ancillary_order_status.SUBMITTED,
      scheduledFor: null,
      examId: null,
      onlineBooked: false,
      mwlSyncStatus: mwl_sync_status.PENDING,
    } as any);

    // The patient becomes a patient of this center (its lists, its file).
    await this.orderRepo
      .query(
        `INSERT INTO patient_clinic (patient_id, branch_id)
         SELECT $1, b.id FROM clinic_branch b WHERE b.clinic_id = $2
          ORDER BY b."isMainBranch" DESC, b."createdAt" ASC LIMIT 1
         ON CONFLICT (patient_id, branch_id) DO NOTHING`,
        [order.patientId, facilityId],
      )
      .catch((e: any) => this.logger.warn(`patient link on take-over failed: ${e?.message}`));

    const [center] = await this.orderRepo.query('SELECT name FROM clinic WHERE id = $1', [facilityId]);
    const centerName = center?.name || 'another radiology center';
    this.logger.log(
      `Radiology request ${order.accessionNumber} taken over by ${facilityId} (was ${previousCenterId ?? 'patient/paper'}) by user ${userId}`,
    );

    // Requesting doctor + the staff of the center it was sent to.
    const staff: Array<{ user_id: string }> = previousCenterId
      ? await this.orderRepo
          .query(`SELECT DISTINCT user_id FROM clinic_staff WHERE clinic_id = $1 AND status = 'ACTIVE' LIMIT 50`, [previousCenterId])
          .catch(() => [])
      : [];
    const recipientIds = [...new Set([order.requesterId, ...staff.map((s) => s.user_id)].filter(Boolean))];
    if (recipientIds.length) {
      this.eventEmitter.emit('order.transferred', {
        eventName: 'order.transferred',
        orderId: order.id,
        recipientIds,
        channels: [NotificationChannel.IN_APP],
        context: {
          orderDescription: `L'examen ${order.accessionNumber} sera réalisé à ${centerName}.`,
          accessionNumber: order.accessionNumber,
          centerName,
        },
        data: { orderId: order.id, orderType: order.type },
      });
    }
    return this.orderRepo.findOne({ where: { id: order.id } });
  }

  /**
   * Returns the original report of an order with its addenda attached
   * (`addenda`, oldest first).
   */
  async getRadiologyResult(
    orderId: string,
    requestingClinicId?: string, // optional for internal legacy calls
  ): Promise<
    | (RadiologyResultEntity & {
        addenda?: RadiologyResultEntity[];
        radiologistName?: string | null;
      })
    | null
  > {
    const result = await this.radiologyResultRepo.findOne({
      where: { orderId, parentResultId: IsNull() },
      relations: ['radiologist', 'technician'],
    });
    if (!result) return null;

    if (requestingClinicId) {
      const order = await this.orderRepo.findOne({ where: { id: orderId } });
      if (!order) return null;

      // Owner access: ordering clinic OR the destination radiology center can read its own results
      if (
        order.clinicId !== requestingClinicId &&
        order.destinationClinicId !== requestingClinicId
      ) {
        // Cross-clinic share access (only exists for signed reports)
        const share = await this.resultShareRepo.findOne({
          where: {
            resultId: result.id,
            sharedWithClinicId: requestingClinicId,
          },
        });
        if (!share)
          throw new ForbiddenException(
            'Access denied to this radiology result',
          );
      }
    }

    const addenda = await this.radiologyResultRepo.find({
      where: { parentResultId: result.id },
      relations: ['radiologist'],
      order: { version: 'ASC' },
    });
    const nameOf = (r: RadiologyResultEntity) =>
      r.radiologist
        ? [r.radiologist.firstName, r.radiologist.lastName].filter(Boolean).join(' ')
        : null;
    return Object.assign(result, {
      radiologistName: nameOf(result),
      addenda: addenda.map((a) => Object.assign(a, { radiologistName: nameOf(a) })),
    });
  }

  async getRadiologyDetail(
    orderId: string,
  ): Promise<RadiologyOrderDetailEntity | null> {
    return this.radiologyDetailRepo.findOne({ where: { orderId } });
  }

  // ─── Lab Results ───────────────────────────────────────────

  async submitLabResult(
    orderId: string,
    data: Partial<LabResultEntity>,
  ): Promise<LabResultEntity> {
    const order = await this.findOrderById(orderId);
    if (order.type !== ancillary_order_type.LAB) {
      throw new BadRequestException('Order is not a lab order');
    }

    // Results can only be filed on an order being worked on; checked before
    // saving so a refused transition never leaves an orphan result row.
    if (order.status === ancillary_order_status.RECEIVED) {
      await this.updateOrderStatus(orderId, ancillary_order_status.IN_PROGRESS, data.performedById);
    } else if (order.status !== ancillary_order_status.IN_PROGRESS) {
      throw new BadRequestException(`Cannot file results on an order in status ${order.status}`);
    }

    data.orderId = orderId;
    const result = this.labResultRepo.create(data);
    const saved = await this.labResultRepo.save(result);

    await this.updateOrderStatus(
      orderId,
      ancillary_order_status.RESULT_READY,
      data.performedById,
    );

    // If critical values, fire urgent notification
    if (data.hasCriticalValues) {
      this.eventEmitter.emit(NOTIFICATION_EVENTS.ORDER_CRITICAL_FINDING, {
        eventName: NOTIFICATION_EVENTS.ORDER_CRITICAL_FINDING,
        orderId: order.id,
        accessionNumber: order.accessionNumber,
        orderType: order.type,
        patientId: order.patientId,
        requesterId: order.requesterId,
        recipientIds: [order.requesterId],
        channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
        context: {
          orderDescription: `CRITICAL: Lab result for ${order.accessionNumber}`,
        },
        data: { orderId: order.id, orderType: order.type },
      });
    }

    return saved;
  }

  /** Facility performing an imaging order (destination, or ordering clinic for walk-ins). */
  async getPerformingFacilityId(orderId: string): Promise<string | null> {
    const o = await this.orderRepo.findOne({
      where: { id: orderId },
      select: ['id', 'clinicId', 'destinationClinicId'],
    });
    return o ? o.destinationClinicId || o.clinicId : null;
  }

  /** Order id of a result row (used by the controller for access checks). */
  async getOrderIdForResult(resultId: string): Promise<string | null> {
    const r = await this.radiologyResultRepo.findOne({
      where: { id: resultId },
      select: ['id', 'orderId'],
    });
    return r?.orderId ?? null;
  }

  /**
   * Signs and locks a draft report. Like prescriptions and letters, the
   * report is signed with the doctor's Ed25519 key over a canonical payload;
   * any later change shows as MODIFIED on the public verification page.
   * `signerDoctorId` is the doctor (linked to the facility) who signs.
   */
  async finalizeResult(
    resultId: string,
    radiologistId: string,
    signerDoctorId: string,
  ): Promise<RadiologyResultEntity> {
    if (!signerDoctorId) {
      throw new ForbiddenException('Only a doctor can sign a radiology report');
    }
    const result = await this.radiologyResultRepo.findOne({
      where: { id: resultId },
      relations: ['order'],
    });
    if (!result) throw new NotFoundException('Radiology result not found');
    if (result.parentResultId) {
      throw new BadRequestException('An addendum cannot be finalized');
    }
    if (result.reportStatus === radiology_report_status.FINAL) {
      throw new ConflictException(
        'This report is already finalized. Create an addendum instead.',
      );
    }
    if (!result.findings?.trim() && !result.impression?.trim() && !result.reportHtml?.trim()) {
      throw new BadRequestException(
        'The report is empty. Write the findings or the conclusion before signing.',
      );
    }

    result.reportStatus = radiology_report_status.FINAL;
    result.finalizedAt = new Date();
    result.radiologistId = radiologistId;
    result.qrToken = result.qrToken || OrdersService.newQrToken();
    const ctx = await this.signingContext(result.orderId);
    Object.assign(
      result,
      await this.signing.sign(signerDoctorId, radiologyReportCanonical(result, ctx.order, ctx.detail)),
    );
    const saved = await this.radiologyResultRepo.save(result);

    // Mark order as COMPLETED — radiologist has written and locked the final report
    await this.orderRepo.update(result.orderId, {
      status: ancillary_order_status.COMPLETED,
    });
    await this.syncMwlWithStatus(result.orderId, ancillary_order_status.COMPLETED);

    const order = result.order;

    if (
      order?.destinationMode === destination_mode.SHIFFA_RADIOLOGY &&
      order.orderingClinicId
    ) {
      // Share record + one notification to the referring doctor
      await this.handleResultReadyDelivery(result.orderId, saved);
    } else if (order?.requesterId) {
      this.eventEmitter.emit(NOTIFICATION_EVENTS.ORDER_RESULT_READY, {
        eventName: NOTIFICATION_EVENTS.ORDER_RESULT_READY,
        orderId: order.id,
        accessionNumber: order.accessionNumber,
        orderType: order.type,
        patientId: order.patientId,
        requesterId: order.requesterId,
        recipientIds: [order.requesterId],
        channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        context: {
          orderDescription: `Radiology report ready for order ${order.accessionNumber}`,
          resultId: saved.id,
        },
        data: { orderId: order.id, orderType: order.type, resultId: saved.id },
      });
    }

    return saved;
  }

  /**
   * Clinic / hospital imaging (no radiologist report): the images are the result.
   * Closes the exam and tells the ordering doctor the images are there. Radiology
   * centers still complete an exam by signing its report (finalizeResult).
   */
  async deliverImagesWithoutReport(orderId: string, userId: string): Promise<AncillaryOrderEntity> {
    const order = await this.orderRepo.findOne({ where: { id: orderId } });
    if (!order || order.type !== ancillary_order_type.RADIOLOGY) {
      throw new NotFoundException('Imaging exam not found');
    }
    const facilityId = order.destinationClinicId || order.clinicId;
    const [facility] = facilityId
      ? await this.orderRepo.query(
          // the facility itself, or the clinic a branch belongs to
          `SELECT facility_type AS type FROM clinic WHERE id = $1
           UNION ALL
           SELECT c.facility_type FROM clinic_branch b JOIN clinic c ON c.id = b.clinic_id WHERE b.id = $1
           LIMIT 1`,
          [facilityId],
        )
      : [];
    if (String(facility?.type ?? '').toUpperCase() === 'RADIOLOGY') {
      throw new BadRequestException({
        code: 'REPORT_REQUIRED',
        message: 'A radiology center completes an exam by signing its report.',
      });
    }
    if (
      ![
        ancillary_order_status.RECEIVED,
        ancillary_order_status.IN_PROGRESS,
        ancillary_order_status.RESULT_READY,
      ].includes(order.status)
    ) {
      throw new BadRequestException({ code: 'ORDER_NOT_IN_PROGRESS', message: `Cannot send images from status ${order.status}` });
    }
    const [images] = await this.orderRepo.query(
      `SELECT 1 FROM radiology_result r
        WHERE r.order_id = $1 AND r.parent_result_id IS NULL
          AND (r.result_document_id IS NOT NULL OR r.dicom_study_instance_uid IS NOT NULL)
       UNION ALL
       SELECT 1 FROM imaging_study s WHERE s.order_id = $1 AND s.document_id IS NOT NULL
          AND s.superseded_at IS NULL AND s.review_state IS DISTINCT FROM 'PENDING'
       LIMIT 1`,
      [orderId],
    );
    if (!images) {
      throw new BadRequestException({ code: 'NO_IMAGES', message: 'Add the images before sending them to the doctor.' });
    }

    await this.orderRepo.update(orderId, { status: ancillary_order_status.COMPLETED });
    await this.syncMwlWithStatus(orderId, ancillary_order_status.COMPLETED);
    this.logger.log(`Imaging ${order.accessionNumber}: images sent to the doctor without a report by ${userId}`);

    if (order.requesterId) {
      this.eventEmitter.emit(NOTIFICATION_EVENTS.ORDER_IMAGES_READY, {
        eventName: NOTIFICATION_EVENTS.ORDER_IMAGES_READY,
        orderId: order.id,
        accessionNumber: order.accessionNumber,
        orderType: order.type,
        patientId: order.patientId,
        requesterId: order.requesterId,
        recipientIds: [order.requesterId],
        channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        context: { accessionNumber: order.accessionNumber },
        data: { orderId: order.id, orderType: order.type },
      });
    }
    return this.findOrderById(orderId);
  }

  async createAddendum(
    originalResultId: string,
    radiologistId: string,
    addendumData: any,
    signerDoctorId: string,
  ): Promise<RadiologyResultEntity> {
    if (!signerDoctorId) {
      throw new ForbiddenException('Only a doctor can sign an addendum');
    }
    const original = await this.radiologyResultRepo.findOne({
      where: { id: originalResultId },
    });
    if (!original) throw new NotFoundException('Radiology result not found');
    if (original.parentResultId) {
      throw new BadRequestException('Add the addendum to the original report.');
    }
    if (original.reportStatus !== radiology_report_status.FINAL) {
      throw new BadRequestException(
        'Can only create addendum on a FINAL report.',
      );
    }
    const text = String(addendumData?.addendumText ?? '').trim();
    if (!text) throw new BadRequestException('Addendum text is required');

    const last = await this.radiologyResultRepo.findOne({
      where: { parentResultId: original.id },
      order: { version: 'DESC' },
    });

    // New version row — the original row is never mutated
    const addendum = this.radiologyResultRepo.create({
      orderId: original.orderId,
      parentResultId: original.id,
      version: (last?.version ?? original.version) + 1,
      reportStatus: radiology_report_status.ADDENDUM,
      addendumText: text,
      addendumAt: new Date(),
      finalizedAt: new Date(),
      isCritical: !!addendumData?.isCritical,
      criticalFindingNote: addendumData?.criticalFindingNote ?? null,
      radiologistId,
      qrToken: OrdersService.newQrToken(),
    });
    // The addendum needs its id inside the signed payload: save, sign, save.
    const saved = await this.radiologyResultRepo.save(addendum);
    const ctx = await this.signingContext(saved.orderId);
    Object.assign(
      saved,
      await this.signing.sign(signerDoctorId, radiologyReportCanonical(saved, ctx.order, ctx.detail)),
    );
    const signed = await this.radiologyResultRepo.save(saved);

    // Tell the referring doctor the signed report changed.
    const order = ctx.order;
    if (order?.requesterId) {
      this.eventEmitter.emit(NOTIFICATION_EVENTS.ORDER_RESULT_READY, {
        eventName: NOTIFICATION_EVENTS.ORDER_RESULT_READY,
        orderId: order.id,
        accessionNumber: order.accessionNumber,
        orderType: order.type,
        patientId: order.orderingClinicPatientId || order.patientId,
        requesterId: order.requesterId,
        recipientIds: [order.requesterId],
        channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        context: {
          orderDescription: `Addendum to the radiology report of order ${order.accessionNumber}`,
          resultId: signed.id,
        },
        data: { orderId: order.id, orderType: order.type, resultId: signed.id, addendum: true },
      });
    }
    return signed;
  }

  /** Signature state of a report row for the UI (cheap hash comparison). */
  async reportSignatureState(result: RadiologyResultEntity) {
    const ctx = await this.signingContext(result.orderId);
    return signatureState(result, radiologyReportCanonical(result, ctx.order, ctx.detail));
  }

  /**
   * Public verification (QR on the printed report). Returns only what is
   * needed to trust the paper: who signed, when, for which exam, and whether
   * the content still matches. No report text, no patient name.
   */
  async verifyRadiologyReportPublic(token: string) {
    if (!/^[0-9a-f]{32}$/i.test(token || '')) throw new NotFoundException('Report not found');
    const result = await this.radiologyResultRepo.findOne({
      where: { qrToken: token },
      relations: ['radiologist'],
    });
    if (!result) throw new NotFoundException('Report not found');
    const ctx = await this.signingContext(result.orderId);
    const order: any = ctx.order
      ? await this.orderRepo.findOne({ where: { id: ctx.order.id }, relations: ['patient'] })
      : null;
    const facilityId = order?.destinationClinicId || order?.clinicId;
    const facility = facilityId
      ? await this.orderRepo.manager
          .query(`SELECT name FROM clinic WHERE id = $1`, [facilityId])
          .then((r: any[]) => r?.[0])
      : null;
    const signature = await this.signing.verify(
      result,
      radiologyReportCanonical(result, ctx.order, ctx.detail),
    );
    const doctor = result.signedByDoctorId
      ? await this.orderRepo.manager.query(
          `SELECT u."firstName", u."lastName" FROM doctor d JOIN "user" u ON u.id = d.user_id WHERE d.id = $1`,
          [result.signedByDoctorId],
        ).then((r: any[]) => r?.[0]).catch(() => null)
      : null;
    const signer = doctor || result.radiologist;
    const p = order?.patient;
    return {
      status: signature === 'VALID' || signature === 'LEGACY' ? 'VERIFIED' : 'NOT_VERIFIED',
      signatureStatus: signature,
      documentType: result.parentResultId ? 'RADIOLOGY_ADDENDUM' : 'RADIOLOGY_REPORT',
      signedAt: result.signedAt ?? result.finalizedAt ?? null,
      doctorName: signer ? `Dr. ${signer.firstName ?? ''} ${signer.lastName ?? ''}`.trim() : null,
      facilityName: facility?.name ?? null,
      patientInitials: p ? `${p.firstName?.[0] || ''}.${p.lastName?.[0] || ''}.` : null,
      accessionNumber: order?.accessionNumber ?? null,
      modality: ctx.detail?.modality ?? null,
      bodyRegion: ctx.detail?.bodyRegion ?? null,
      version: result.version,
      verifiedAt: new Date().toISOString(),
    };
  }

  private async handleResultReadyDelivery(
    orderId: string,
    result: RadiologyResultEntity,
  ): Promise<void> {
    const order = await this.orderRepo.findOne({ where: { id: orderId } });
    if (
      !order ||
      order.destinationMode !== destination_mode.SHIFFA_RADIOLOGY ||
      !order.orderingClinicId
    ) {
      return; // standalone or internal order — nothing to share
    }

    // 1. Create share record (idempotent due to unique index)
    try {
      await this.resultShareRepo.upsert(
        {
          resultId: result.id,
          orderId: order.id,
          sharedWithClinicId: order.orderingClinicId,
          sharedWithUserId: order.requesterId,
          sharedByClinicId: order.clinicId,
        },
        ['resultId', 'sharedWithClinicId'], // conflict columns
      );
    } catch (e) {
      this.logger.warn(`Result share already exists for result ${result.id}`);
    }

    // 2. Notify referring doctor
    this.eventEmitter.emit(NOTIFICATION_EVENTS.ORDER_RESULT_READY, {
      eventName: NOTIFICATION_EVENTS.ORDER_RESULT_READY,
      orderId: order.id,
      accessionNumber: order.accessionNumber,
      orderType: order.type,
      patientId: order.orderingClinicPatientId || order.patientId,
      requesterId: order.requesterId,
      recipientIds: [order.requesterId],
      channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
      context: {
        orderDescription: `Radiology report ready for order ${order.accessionNumber}`,
        resultId: result.id,
      },
      data: { orderId: order.id, orderType: order.type, resultId: result.id },
    });
  }

  async notifyCriticalFinding(resultId: string): Promise<void> {
    const result = await this.radiologyResultRepo.findOne({
      where: { id: resultId },
      relations: ['order'],
    });
    if (!result) throw new NotFoundException('Radiology result not found');

    if (!result.isCritical) return;

    const order = result.order;
    // Walk-ins and paper referrals have no Shiffa doctor to alert; the
    // radiologist calls the outside doctor directly.
    if (!order?.requesterId) return;

    // Fire high-priority emergency notification
    this.eventEmitter.emit(NOTIFICATION_EVENTS.CRITICAL_FINDING_ALERT, {
      eventName: NOTIFICATION_EVENTS.CRITICAL_FINDING_ALERT,
      orderId: order.id,
      accessionNumber: order.accessionNumber,
      patientId: order.orderingClinicPatientId || order.patientId,
      recipientIds: [order.requesterId], // The referring doctor
      channels: [NotificationChannel.IN_APP, NotificationChannel.SMS], // Urgent channels
      context: {
        orderDescription: `CRITICAL FINDING: Radiology report for order ${order.accessionNumber}`,
        criticalNote: result.criticalFindingNote,
        resultId: result.id,
        priority: 'CRITICAL',
      },
    });
  }

  async getSharedResultsForClinic(
    clinicId: string,
    patientId?: string,
  ): Promise<RadiologyResultShareEntity[]> {
    const qb = this.resultShareRepo
      .createQueryBuilder('share')
      // Join the result for report text + status
      .leftJoinAndSelect('share.result', 'result')
      // Join the order for modality, body region, accession number, and the two patient IDs
      .leftJoinAndSelect('share.order', 'order')
      // Join the radiology center clinic for the "shared by" card label
      .leftJoinAndSelect('share.sharedByClinic', 'sharedByClinic')
      // Filter: only shares belonging to this referring clinic
      .where('share.sharedWithClinicId = :clinicId', { clinicId })
      // Only return finalized reports (FINAL or ADDENDUM) — never expose drafts
      .andWhere('result.reportStatus IN (:...statuses)', {
        statuses: ['FINAL', 'ADDENDUM'],
      })
      .orderBy('share.sharedAt', 'DESC');

    if (patientId) {
      // IMPORTANT: filter on orderingClinicPatientId, NOT order.patientId
      qb.andWhere('order.orderingClinicPatientId = :patientId', { patientId });
    }

    return qb.getMany();
  }

  async getLabResult(orderId: string): Promise<LabResultEntity | null> {
    return this.labResultRepo.findOne({
      where: { orderId },
      relations: ['performedBy'],
    });
  }

  async getLabDetail(orderId: string): Promise<LabOrderDetailEntity | null> {
    return this.labDetailRepo.findOne({ where: { orderId } });
  }

  // ─── Patient Document Uploads ──────────────────────────────

  async submitPatientUpload(
    orderId: string,
    fileUrl: string,
    patientId: string,
  ): Promise<PatientDocumentRequestEntity> {
    const order = await this.findOrderById(orderId);
    if (order.type !== ancillary_order_type.PATIENT_DOCUMENT_REQUEST) {
      throw new BadRequestException('Order is not a patient document request');
    }

    // patientId from token is the USER id — resolve the patient entity to compare
    const patient = await this.patientRepo.findOne({
      where: { userId: patientId },
      select: ['id', 'userId'],
    });
    if (!patient || order.patientId !== patient.id) {
      throw new BadRequestException('This order does not belong to you');
    }

    const docRequest = await this.patientDocRepo.findOne({
      where: { orderId },
    });
    if (!docRequest) throw new NotFoundException('Document request not found');

    docRequest.uploadedFileUrl = fileUrl;
    docRequest.uploadedAt = new Date();
    const saved = await this.patientDocRepo.save(docRequest);

    // Update order status → RESULT_READY
    order.status = ancillary_order_status.RESULT_READY;
    await this.orderRepo.save(order);

    // Fetch patient name for better notification
    const patientDetails = await this.patientRepo.findOne({
      where: { id: order.patientId },
      relations: ['user'],
    });
    const patientName = patientDetails?.user
      ? `${patientDetails.user.firstName} ${patientDetails.user.lastName}`
      : 'A patient';

    // Notify the doctor that patient uploaded the document
    this.eventEmitter.emit(NOTIFICATION_EVENTS.PATIENT_UPLOAD_COMPLETED, {
      eventName: NOTIFICATION_EVENTS.PATIENT_UPLOAD_COMPLETED,
      orderId: order.id,
      accessionNumber: order.accessionNumber,
      orderType: order.type,
      patientId: order.patientId,
      requesterId: order.requesterId,
      recipientIds: [order.requesterId],
      channels: [NotificationChannel.IN_APP],
      context: {
        orderDescription: `${patientName} has uploaded the requested document: ${docRequest.requestTitle}`,
      },
      data: { orderId: order.id, orderType: order.type, fileUrl },
    });

    await this.notifyDoctorViaChat(order, saved);

    return saved;
  }

  // ─── Notification Helpers ──────────────────────────────────

  private async emitOrderNotification(
    order: AncillaryOrderEntity,
  ): Promise<void> {
    if (order.status === ancillary_order_status.SCHEDULED) {
      return;
    }

    if (order.destinationMode === destination_mode.PATIENT) {
      // Resolve the patient and check if they have an active user account
      const patient = await this.patientRepo.findOne({
        where: { id: order.patientId },
        relations: ['user'],
      });

      const hasActiveUser = Boolean(
        patient?.userId && patient?.user && patient.user.isActive,
      );
      const patientUserId = patient?.userId || order.patientId;

      // Fetch doctor name
      let doctorName = 'Votre médecin';
      if (order.requesterId) {
        const doctorUser = await this.userRepo.findOne({
          where: { id: order.requesterId },
          select: ['firstName', 'lastName'],
        });
        if (doctorUser) {
          doctorName =
            `Dr. ${doctorUser.firstName || ''} ${doctorUser.lastName || ''}`.trim();
        }
      }

      // Fetch request details
      const detail = await this.patientDocRepo.findOne({
        where: { orderId: order.id },
      });
      const requestedDocName = detail?.requestTitle || 'un document';

      // EMAIL ONLY if the patient has an active portal user account
      const channels: NotificationChannel[] = hasActiveUser
        ? [NotificationChannel.IN_APP, NotificationChannel.EMAIL]
        : [NotificationChannel.IN_APP];

      this.eventEmitter.emit(NOTIFICATION_EVENTS.PATIENT_UPLOAD_REQUESTED, {
        eventName: NOTIFICATION_EVENTS.PATIENT_UPLOAD_REQUESTED,
        orderId: order.id,
        accessionNumber: order.accessionNumber,
        orderType: order.type,
        patientId: order.patientId,
        requesterId: order.requesterId,
        recipientIds: [patientUserId],
        channels,
        context: {
          doctorName,
          documentName: requestedDocName,
          instructions: detail?.instructions || '',
          orderDescription: `${doctorName} vous demande de lui envoyer le document : ${requestedDocName}`,
        },
        data: {
          orderId: order.id,
          doctorName,
          documentName: requestedDocName,
          instructions: detail?.instructions || '',
        },
      });
    } else if (
      [
        destination_mode.INTERNAL,
        destination_mode.PAPER_REFERRAL,
        destination_mode.SHIFFA_RADIOLOGY,
        destination_mode.SHIFFA_LAB,
      ].includes(order.destinationMode)
    ) {
      await this.notifyPerformingFacility(order);
    }
    // EXTERNAL orders don't send notifications — they generate a QR paper order
  }

  /** A new lab / imaging request: tells the people who handle it at the performing facility. */
  private async notifyPerformingFacility(order: AncillaryOrderEntity): Promise<void> {
    const recipientIds = await facilityRequestRecipients(
      this.orderRepo.manager,
      order.destinationClinicId ?? order.clinicId,
      order.type,
      order.destinationBranchId ?? order.branchId,
    );
    if (!recipientIds.length) return;
    this.eventEmitter.emit(NOTIFICATION_EVENTS.ORDER_SUBMITTED, {
      eventName:
        order.isStat || (order.priority && order.priority !== order_priority.ROUTINE)
          ? 'order.submitted_urgent'
          : NOTIFICATION_EVENTS.ORDER_SUBMITTED,
      orderId: order.id,
      accessionNumber: order.accessionNumber,
      orderType: order.type,
      patientId: order.patientId,
      requesterId: order.requesterId,
      recipientIds,
      channels: [NotificationChannel.IN_APP],
      context: { priority: order.priority },
      data: { orderId: order.id, orderType: order.type },
    });
  }

  private emitStatusChangeNotification(
    order: AncillaryOrderEntity,
    previousStatus: ancillary_order_status,
  ): void {
    const statusEventMap: Record<string, string> = {
      [ancillary_order_status.RECEIVED]: NOTIFICATION_EVENTS.ORDER_RECEIVED,
      [ancillary_order_status.IN_PROGRESS]:
        NOTIFICATION_EVENTS.ORDER_IN_PROGRESS,
      [ancillary_order_status.RESULT_READY]:
        NOTIFICATION_EVENTS.ORDER_RESULT_READY,
      [ancillary_order_status.REJECTED]: NOTIFICATION_EVENTS.ORDER_REJECTED,
      [ancillary_order_status.CANCELLED]: NOTIFICATION_EVENTS.ORDER_CANCELLED,
    };

    const eventName = statusEventMap[order.status];
    if (!eventName) return;

    // Notify the requesting doctor for all status changes
    this.eventEmitter.emit(eventName, {
      eventName,
      orderId: order.id,
      accessionNumber: order.accessionNumber,
      orderType: order.type,
      patientId: order.patientId,
      requesterId: order.requesterId,
      recipientIds: [order.requesterId],
      channels: [NotificationChannel.IN_APP],
      context: {
        orderDescription: `Order ${order.accessionNumber} is now ${order.status}`,
      },
      data: { orderId: order.id, orderType: order.type, newStatus: order.status },
    });
  }

  // ─── Scheduled Orders Processor ────────────────────────────
  // Called by a cron job to activate scheduled orders

  async activateScheduledOrders(): Promise<number> {
    const now = new Date();
    const scheduledOrders = await this.orderRepo.find({
      where: {
        status: ancillary_order_status.SCHEDULED,
      },
    });

    let activated = 0;
    for (const order of scheduledOrders) {
      if (order.scheduledFor && new Date(order.scheduledFor) <= now) {
        order.status = ancillary_order_status.SUBMITTED;
        await this.orderRepo.save(order);
        // The facility was told when the request was made; only a request to the patient starts now.
        if (order.destinationMode === destination_mode.PATIENT) await this.emitOrderNotification(order);
        activated++;
        this.logger.log(`Activated scheduled order ${order.accessionNumber}`);
      }
    }

    return activated;
  }

  // ─── Chat Notifications for Patient Document Requests ──────

  private async notifyPatientViaChat(
    order: AncillaryOrderEntity,
    detail: any,
  ): Promise<void> {
    try {
      const patient = await this.patientRepo.findOne({
        where: { id: order.patientId },
        relations: ['user'],
      });

      if (!patient || !patient.userId) {
        this.logger.log(
          `Skipping chat notification for order ${order.accessionNumber}: patient has no user account`,
        );
        return;
      }

      let doctorName = 'Your Doctor';
      const doctorUser = await this.userRepo.findOne({
        where: { id: order.requesterId },
        select: ['id', 'firstName', 'lastName'],
      });
      if (doctorUser) {
        doctorName =
          `Dr. ${doctorUser.firstName || ''} ${doctorUser.lastName || ''}`.trim();
      }

      const conversation =
        await this.conversationService.ensurePatientDoctorPair(
          patient.userId,
          order.requesterId,
          order.requesterId,
        );

      const requestTitle = detail?.requestTitle || 'Medical Document Request';

      await this.messageService.sendSystemMessage({
        conversationId: conversation.id,
        action: 'DOCUMENT_REQUEST',
        metadata: {
          orderId: order.id,
          orderAccession: order.accessionNumber,
          requestTitle,
          instructions: detail?.instructions || '',
          dueDate: detail?.dueDate || null,
          priority: order.priority,
          requestedByName: doctorName,
          deepLinkUrl: `/User/MyRequests?orderId=${order.id}`,
        },
        triggeredBy: order.requesterId,
        triggeredByType: ParticipantType.DOCTOR,
        content: `Document Request: ${requestTitle}`,
      });

      this.logger.log(
        `Sent chat notification for doc request ${order.accessionNumber} to patient ${patient.userId}`,
      );
    } catch (err: any) {
      this.logger.error(
        `Failed to notify patient via chat: ${err.message}`,
        err.stack,
      );
    }
  }

  private async notifyDoctorViaChat(
    order: AncillaryOrderEntity,
    detail?: any,
  ): Promise<void> {
    try {
      const patient = await this.patientRepo.findOne({
        where: { id: order.patientId },
        relations: ['user'],
      });

      if (!patient || !patient.userId) {
        return;
      }

      const patientName = patient.user
        ? `${patient.user.firstName || ''} ${patient.user.lastName || ''}`.trim()
        : 'Patient';

      const conversation =
        await this.conversationService.ensurePatientDoctorPair(
          patient.userId,
          order.requesterId,
          patient.userId,
        );

      const requestTitle = detail?.requestTitle || 'Requested Document';

      await this.messageService.sendSystemMessage({
        conversationId: conversation.id,
        action: 'DOCUMENT_UPLOADED',
        metadata: {
          orderId: order.id,
          orderAccession: order.accessionNumber,
          requestTitle,
          patientName,
          uploadedFileUrl: detail?.uploadedFileUrl,
          patientId: order.patientId,
          deepLinkUrl: `/doctor/patient/${order.patientId}`,
        },
        triggeredBy: patient.userId,
        triggeredByType: ParticipantType.PATIENT,
        content: `Document Uploaded: ${requestTitle}`,
      });

      this.logger.log(
        `Sent chat notification for uploaded doc ${order.accessionNumber} to doctor ${order.requesterId}`,
      );
    } catch (err: any) {
      this.logger.error(
        `Failed to notify doctor via chat: ${err.message}`,
        err.stack,
      );
    }
  }
}
