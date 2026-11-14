import { v4 as uuidv4 } from 'uuid';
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
import { Repository } from 'typeorm';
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
  radiology_report_status,
  NotificationChannel,
  ParticipantType,
} from 'src/common/enum/all.enum';
import { NOTIFICATION_EVENTS } from 'src/notification/events/notification-events';
import { UserEntity } from 'src/user/entity/user.entity';
import { ConversationService } from 'src/chat_message/conversation.service';
import { MessageService } from 'src/chat_message/message.service';
import { VisitEntity } from 'src/visit/entity/visit.entity';
import { DocumentSigningService } from 'src/common/signing/document-signing.service';
import {
  computeCanonicalHash,
  orderCanonical,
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
  ) {}

  async onModuleInit() {
    // No-op: accession numbers are now timestamp-based, no counter needed
    this.logger.log('OrdersService initialized');
  }

  // ─── Accession Number ──────────────────────────────────────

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

    const year = new Date().getFullYear();
    // Use timestamp (ms) + random 3-digit suffix to guarantee uniqueness across restarts
    const ts = Date.now().toString(36).toUpperCase(); // base-36 timestamp
    const rnd = Math.floor(Math.random() * 1000)
      .toString()
      .padStart(3, '0');
    return `SHF-${prefix}-${year}-${ts}${rnd}`;
  }

  // ─── Create Order ──────────────────────────────────────────

  async createOrder(
    data: Partial<AncillaryOrderEntity>,
    detail?: any,
  ): Promise<AncillaryOrderEntity> {
    // Generate accession number
    data.accessionNumber = this.generateAccessionNumber(data.type);

    // If scheduled for a future date, set status to SCHEDULED
    if (data.scheduledFor && new Date(data.scheduledFor) > new Date()) {
      data.status = ancillary_order_status.SCHEDULED;
    } else {
      data.status = ancillary_order_status.SUBMITTED;
    }

    if (data.destinationMode === destination_mode.EXTERNAL) {
      data.externalQrToken = uuidv4();
    }

    // Save the main order
    const order = this.orderRepo.create(data);
    const savedOrder = await this.orderRepo.save(order);

    // Save the type-specific detail record
    if (detail) {
      await this.saveOrderDetail(savedOrder.id, savedOrder.type, detail);
    }

    if (savedOrder.type === ancillary_order_type.PATIENT_DOCUMENT_REQUEST) {
      await this.notifyPatientViaChat(savedOrder, detail);
    }

    // Fire notification based on destination
    this.emitOrderNotification(savedOrder);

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
        'serviceUnit',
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
        'serviceUnit',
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
      relations: ['patient', 'requester', 'serviceUnit'],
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
      .leftJoinAndSelect('order.serviceUnit', 'serviceUnit')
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
      } else if (order.type === ancillary_order_type.PHARMACY) {
        order['detail'] = await this.pharmacyDetailRepo.findOne({
          where: { orderId: order.id },
        });
      }
    }
    return orders;
  }

  async getOrdersForUserPatient(
    userId: string,
    type?: ancillary_order_type,
    branchId?: string,
    clinicId?: string,
  ): Promise<AncillaryOrderEntity[]> {
    // Resolve the patient entity from the user ID
    const patient = await this.patientRepo.findOne({
      where: { userId },
      select: ['id', 'userId'],
    });
    return this.getOrdersForPatient(
      patient?.id,
      type,
      branchId,
      clinicId,
      userId,
    );
  }

  async getOrdersForserviceUnit(
    serviceUnitId: string,
    status?: ancillary_order_status,
    type?: ancillary_order_type,
  ): Promise<AncillaryOrderEntity[]> {
    const where: any = { serviceUnitId };
    if (status) where.status = status;
    if (type) where.type = type;

    const orders = await this.orderRepo.find({
      where,
      relations: ['patient', 'requester'],
      order: { createdAt: 'DESC' },
    });

    // Hydrate type-specific detail so the worklist can show procedure info
    for (const order of orders) {
      if (order.type === ancillary_order_type.RADIOLOGY) {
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

  async getOrdersForRequester(
    requesterId: string,
  ): Promise<AncillaryOrderEntity[]> {
    return this.orderRepo.find({
      where: { requesterId },
      relations: ['patient', 'serviceUnit'],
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
      where,
      relations: ['patient', 'requester'],
      order: { createdAt: 'DESC' },
    });

    // Hydrate type-specific detail records
    for (const order of orders) {
      if (order.type === ancillary_order_type.RADIOLOGY) {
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

  async submitRadiologyResult(
    orderId: string,
    data: Partial<RadiologyResultEntity>,
  ): Promise<RadiologyResultEntity> {
    const order = await this.findOrderById(orderId);
    if (order.type !== ancillary_order_type.RADIOLOGY) {
      throw new BadRequestException('Order is not a radiology order');
    }

    data.orderId = orderId;

    let saved;
    // Check if result already exists (e.g. created by DICOM agent)
    const existing = await this.radiologyResultRepo.findOne({
      where: { orderId },
    });
    if (existing) {
      // Merge new data
      Object.assign(existing, data);
      saved = await this.radiologyResultRepo.save(existing);
    } else {
      const result = this.radiologyResultRepo.create(data);
      saved = await this.radiologyResultRepo.save(result);
    }

    // Update order status to RESULT_READY
    await this.updateOrderStatus(
      orderId,
      ancillary_order_status.RESULT_READY,
      data.radiologistId,
    );

    // If critical finding, fire urgent notification
    if (data.isCritical) {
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
          orderDescription: `CRITICAL: Radiology result for ${order.accessionNumber}`,
          reason: data.criticalFindingNote,
        },
        data: { orderId: order.id },
      });
    }

    return saved;
  }

  async getRadiologyResult(
    orderId: string,
    requestingClinicId?: string, // optional for internal legacy calls
  ): Promise<RadiologyResultEntity | null> {
    const result = await this.radiologyResultRepo.findOne({
      where: { orderId },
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
        // Cross-clinic share access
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

    return result;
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
        data: { orderId: order.id },
      });
    }

    return saved;
  }

  async finalizeResult(
    resultId: string,
    radiologistId: string,
  ): Promise<RadiologyResultEntity> {
    const result = await this.radiologyResultRepo.findOneOrFail({
      where: { id: resultId },
      relations: ['order'],
    });

    if (result.reportStatus === radiology_report_status.FINAL) {
      throw new ConflictException(
        'This report is already finalized. Create an addendum instead.',
      );
    }

    result.reportStatus = radiology_report_status.FINAL;
    result.finalizedAt = new Date();
    result.radiologistId = radiologistId;
    const saved = await this.radiologyResultRepo.save(result);

    // Mark order as COMPLETED — radiologist has written and locked the final report
    await this.orderRepo.update(result.orderId, {
      status: ancillary_order_status.COMPLETED,
    });

    const order = result.order;

    // Always notify the requesting doctor regardless of order mode
    if (order?.requesterId) {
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
        data: { orderId: order.id, resultId: saved.id },
      });
    }

    // Cross-clinic share record for SHIFFA_RADIOLOGY orders
    await this.handleResultReadyDelivery(result.orderId, saved);

    return saved;
  }

  async createAddendum(
    originalResultId: string,
    radiologistId: string,
    addendumData: Partial<RadiologyResultEntity>,
  ): Promise<RadiologyResultEntity> {
    const original = await this.radiologyResultRepo.findOneOrFail({
      where: { id: originalResultId },
    });

    if (original.reportStatus !== radiology_report_status.FINAL) {
      throw new BadRequestException(
        'Can only create addendum on a FINAL report.',
      );
    }

    // Create new version row — original row is NEVER mutated
    const addendum = this.radiologyResultRepo.create({
      ...addendumData,
      orderId: original.orderId,
      parentResultId: original.id,
      version: original.version + 1,
      reportStatus: radiology_report_status.ADDENDUM,
      radiologistId,
    });

    return this.radiologyResultRepo.save(addendum);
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
      data: { orderId: order.id, resultId: result.id },
    });
  }

  async notifyCriticalFinding(resultId: string): Promise<void> {
    const result = await this.radiologyResultRepo.findOneOrFail({
      where: { id: resultId },
      relations: ['order'],
    });

    if (!result.isCritical) return;

    const order = result.order;
    if (
      order.destinationMode !== destination_mode.SHIFFA_RADIOLOGY ||
      !order.orderingClinicId
    ) {
      return; // Standalone: handled locally by the radiologist
    }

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
      data: { orderId: order.id, fileUrl },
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
      order.destinationMode === destination_mode.INTERNAL ||
      order.destinationMode === destination_mode.PAPER_REFERRAL
    ) {
      // Notify the facility service staff
      // The listener will resolve the staff members from the serviceUnitId or destinationClinicId
      this.eventEmitter.emit(NOTIFICATION_EVENTS.ORDER_SUBMITTED, {
        eventName: NOTIFICATION_EVENTS.ORDER_SUBMITTED,
        orderId: order.id,
        accessionNumber: order.accessionNumber,
        orderType: order.type,
        patientId: order.patientId,
        requesterId: order.requesterId,
        serviceUnitId: order.serviceUnitId,
        recipientIds: [], // Resolved by listener based on serviceUnitId or destinationClinicId
        channels: [NotificationChannel.IN_APP],
        context: {
          orderDescription:
            order.destinationMode === destination_mode.PAPER_REFERRAL
              ? `Walk-in paper referral from ${order.externalReferringDoctorName ?? 'external doctor'}: ${order.accessionNumber}`
              : `Walk-in order: ${order.accessionNumber}`,
          priority: order.priority,
          isPaperReferral:
            order.destinationMode === destination_mode.PAPER_REFERRAL,
          externalReferringDoctorName: order.externalReferringDoctorName,
          externalReferringClinicName: order.externalReferringClinicName,
        },
        data: {
          orderId: order.id,
          serviceUnitId: order.serviceUnitId,
          destinationClinicId: order.destinationClinicId,
        },
      });
    } else if (order.destinationMode === destination_mode.SHIFFA_RADIOLOGY) {
      // Notify radiology center staff (scoped to destinationClinicId)
      this.eventEmitter.emit(NOTIFICATION_EVENTS.ORDER_SUBMITTED, {
        eventName: NOTIFICATION_EVENTS.ORDER_SUBMITTED,
        orderId: order.id,
        accessionNumber: order.accessionNumber,
        orderType: order.type,
        patientId: order.patientId,
        requesterId: order.requesterId,
        // recipientIds resolved by listener: all RADIOLOGIST + RADIOLOGY_TECHNICIAN staff
        // in destinationClinicId
        destinationClinicId: order.destinationClinicId,
        recipientIds: [], // listener resolves from destinationClinicId
        channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        context: {
          orderDescription: `New radiology order from Dr. X: ${order.accessionNumber}`,
          priority: order.priority,
          orderingClinicId: order.orderingClinicId,
        },
        data: { orderId: order.id },
      });
    }
    // EXTERNAL orders don't send notifications — they generate a QR paper order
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
      data: { orderId: order.id, newStatus: order.status },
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
        this.emitOrderNotification(order);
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
