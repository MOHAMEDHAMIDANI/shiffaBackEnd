import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, In, Not } from 'typeorm';
import {
  ancillary_order_status as Status,
  ancillary_order_type,
  NotificationChannel,
  radiology_report_status,
} from 'src/common/enum/all.enum';
import { NOTIFICATION_EVENTS } from 'src/notification/events/notification-events';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { AncillaryOrderEntity } from './entity/ancillary_order.entity';
import { RadiologyOrderDetailEntity } from './entity/radiology_order_detail.entity';
import { RadiologyResultEntity } from './entity/radiology_result.entity';
import { OrdersService } from './orders.service';
import { RedoLinks, redoLinks } from './redo-links';
import { facilityRequestRecipients } from './request-recipients';

/** Nothing to redo yet, or an exam that will not happen. */
const CLOSED = [Status.COMPLETED, Status.CANCELLED, Status.REJECTED];

/**
 * Redoing an imaging exam. What the doctor already received is never replaced:
 *  - before the exam is sent or signed, the same exam goes back to the scanner and its
 *    images are kept as "replaced";
 *  - after, a new exam linked to the first is created. The first is not touched.
 */
@Injectable()
export class ExamRedoService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly orders: OrdersService,
    private readonly access: PatientAccessService,
    private readonly events: EventEmitter2,
  ) {}

  /** The exam was sent to the doctor, or its report signed: nothing in it may change any more. */
  async isDelivered(orderId: string): Promise<boolean> {
    const [row] = await this.dataSource.query(
      `SELECT 1 FROM ancillary_order o
         LEFT JOIN radiology_result r ON r.order_id = o.id AND r.parent_result_id IS NULL
        WHERE o.id = $1 AND (o.status = 'COMPLETED' OR r.report_status = 'FINAL')`,
      [orderId],
    );
    return !!row;
  }

  /** For the exam screens: its links, and which redo this person may start (null: none). */
  async state(orderId: string, user: any): Promise<Partial<RedoLinks> & { canRedo: 'SAME_EXAM' | 'NEW_EXAM' | null }> {
    const order = await this.dataSource.getRepository(AncillaryOrderEntity).findOne({ where: { id: orderId } });
    if (!order || order.type !== ancillary_order_type.RADIOLOGY) return { canRedo: null };
    const links = (await redoLinks(this.dataSource, [orderId])).get(orderId);
    const team = await this.isTeam(user, orderId);
    let canRedo: 'SAME_EXAM' | 'NEW_EXAM' | null = null;
    if (await this.isDelivered(orderId)) {
      if (!(await this.openRedo(orderId)) && (await this.isExamDoctor(user, order))) canRedo = 'NEW_EXAM';
    } else if (team && order.status === Status.RESULT_READY) canRedo = 'SAME_EXAM';
    // The reason is between the doctor and the imaging team, not for the patient.
    const redoOf = links?.redoOf ? { ...links.redoOf, reason: team || order.requesterId === user.sub ? links.redoOf.reason : null } : null;
    return { ...links, redoOf, ...(team ? {} : { pendingImages: 0, replacedImages: 0 }), canRedo };
  }

  private async isTeam(user: any, orderId: string) {
    return (
      (await this.access.canActOnImagingOrder(user, orderId, 'perform')) ||
      (await this.access.canActOnImagingOrder(user, orderId, 'report'))
    );
  }

  /** The doctor who requested the exam, or a doctor of the facility that did it. */
  private async isExamDoctor(user: any, order: AncillaryOrderEntity) {
    const facilityId = order.destinationClinicId || order.clinicId;
    return order.requesterId === user.sub || (!!facilityId && !!(await this.access.getFacilityDoctorId(user, facilityId)));
  }

  async redo(
    orderId: string,
    user: any,
    rawReason?: string,
  ): Promise<{ mode: 'SAME_EXAM' | 'NEW_EXAM'; orderId: string; accessionNumber: string }> {
    const reason = String(rawReason ?? '').trim().slice(0, 500);
    if (!reason) throw new BadRequestException({ code: 'REDO_REASON_REQUIRED', message: 'Say why the exam must be redone.' });
    const order = await this.dataSource.getRepository(AncillaryOrderEntity).findOne({ where: { id: orderId } });
    if (!order || order.type !== ancillary_order_type.RADIOLOGY) throw new NotFoundException('Imaging exam not found');

    if (await this.isDelivered(orderId)) {
      if (!(await this.isExamDoctor(user, order))) {
        throw new ForbiddenException({
          code: 'REDO_DOCTOR_ONLY',
          message: 'Only the doctor who requested this exam, or a doctor of the facility that did it, can ask for a redo.',
        });
      }
      if (await this.openRedo(orderId)) {
        throw new BadRequestException({ code: 'REDO_ALREADY_OPEN', message: 'A redo of this exam is already in progress.' });
      }
      const created = await this.createLinkedExam(order, reason);
      await this.notifyRequested(order, created, reason, order.requesterId === user.sub);
      return { mode: 'NEW_EXAM', orderId: created.id, accessionNumber: created.accessionNumber };
    }

    if (!(await this.isTeam(user, orderId))) {
      throw new ForbiddenException({
        code: 'IMAGING_TEAM_ONLY',
        message: 'Only the imaging team of the performing facility can send these images',
      });
    }
    if (order.status !== Status.RESULT_READY) {
      throw new BadRequestException({ code: 'REDO_NO_IMAGES_YET', message: 'This exam has no images yet: there is nothing to redo.' });
    }
    await this.dataSource.transaction(async (m) => {
      await m.query(
        `UPDATE imaging_study SET superseded_at = now(), superseded_reason = $2, updated_at = now()
          WHERE order_id = $1 AND superseded_at IS NULL AND review_state IS DISTINCT FROM 'PENDING'`,
        [orderId, reason],
      );
      // The text already written stays as a draft; the images it was written on are no longer current.
      await m.query(
        `UPDATE radiology_result
            SET result_document_id = NULL, dicom_study_instance_uid = NULL, dicom_series_count = 0, dicom_image_count = 0, study_date = NULL
          WHERE order_id = $1 AND parent_result_id IS NULL AND report_status <> 'FINAL'`,
        [orderId],
      );
    });
    // Also puts the exam back on the scanner's list.
    await this.orders.updateOrderStatus(orderId, Status.IN_PROGRESS, user.sub, reason);
    return { mode: 'SAME_EXAM', orderId, accessionNumber: order.accessionNumber };
  }

  /** The redo of this exam that is not finished yet. */
  openRedo(orderId: string): Promise<AncillaryOrderEntity | null> {
    return this.dataSource.getRepository(AncillaryOrderEntity).findOne({
      where: { repeatOfOrderId: orderId, status: Not(In(CLOSED)) },
      relations: ['patient'],
      order: { createdAt: 'DESC' },
    });
  }

  /** A new exam like the first: same patient, doctor, facility and exam; its own number, images and report. */
  async createLinkedExam(
    first: AncillaryOrderEntity,
    reason: string,
    /** The images already exist: a closed facility changes nothing. */
    alreadyDone = false,
  ): Promise<AncillaryOrderEntity> {
    const detail = await this.dataSource.getRepository(RadiologyOrderDetailEntity).findOne({ where: { orderId: first.id } });
    let copy: any;
    if (detail) {
      const { id: _id, orderId: _orderId, order: _order, ...rest } = detail as any;
      copy = rest;
    }
    return this.orders.createOrder(
      {
        type: first.type,
        priority: first.priority,
        isStat: first.isStat,
        destinationMode: first.destinationMode,
        patientId: first.patientId,
        visitId: first.visitId,
        requesterId: first.requesterId,
        clinicId: first.clinicId,
        branchId: first.branchId,
        orderingClinicId: first.orderingClinicId,
        orderingClinicPatientId: first.orderingClinicPatientId,
        destinationClinicId: first.destinationClinicId,
        destinationBranchId: first.destinationBranchId,
        externalDestinationName: first.externalDestinationName,
        externalReferringDoctorName: first.externalReferringDoctorName,
        externalReferringClinicName: first.externalReferringClinicName,
        paperOrderReference: first.paperOrderReference,
        catalogItemId: first.catalogItemId,
        examId: first.examId,
        clinicalIndication: first.clinicalIndication,
        specialInstructions: first.specialInstructions,
        includeInReport: first.includeInReport,
        repeatOfOrderId: first.id,
        repeatReason: reason,
      },
      copy,
      { notifyFacility: false, skipOpenCheck: alreadyDone },
    );
  }

  /** The doctor asks: the imaging staff is told why. The center starts it: the requesting doctor is told. */
  private async notifyRequested(first: AncillaryOrderEntity, redo: AncillaryOrderEntity, reason: string, byRequester: boolean) {
    const recipientIds = byRequester
      ? await facilityRequestRecipients(
          this.dataSource,
          redo.destinationClinicId ?? redo.clinicId,
          redo.type,
          redo.destinationBranchId ?? redo.branchId,
        )
      : [first.requesterId];
    this.emit(byRequester ? NOTIFICATION_EVENTS.ORDER_REDO_REQUESTED : NOTIFICATION_EVENTS.ORDER_REDO_PLANNED, redo, recipientIds, {
      firstAccessionNumber: first.accessionNumber,
      reason,
    });
  }

  /** Images arrived for an exam already sent: the imaging staff (and the doctor who signed it) decide. */
  async notifyLateImages(order: AncillaryOrderEntity) {
    const staff = await facilityRequestRecipients(
      this.dataSource,
      order.destinationClinicId ?? order.clinicId,
      order.type,
      order.destinationBranchId ?? order.branchId,
    );
    const signed = await this.dataSource.getRepository(RadiologyResultEntity).findOne({
      where: { orderId: order.id, reportStatus: radiology_report_status.FINAL },
      select: ['id', 'radiologistId'],
    });
    this.emit(NOTIFICATION_EVENTS.ORDER_IMAGES_PENDING, order, [...new Set([...staff, signed?.radiologistId].filter(Boolean))]);
  }

  /** The requesting doctor: more images, or the exam was redone. */
  notifyRequester(event: string, order: AncillaryOrderEntity, context: Record<string, any> = {}) {
    this.emit(event, order, [order.requesterId], context);
  }

  private emit(eventName: string, order: AncillaryOrderEntity, recipientIds: string[], context: Record<string, any> = {}) {
    const to = recipientIds.filter(Boolean);
    if (!to.length) return;
    this.events.emit(eventName, {
      eventName,
      orderId: order.id,
      accessionNumber: order.accessionNumber,
      orderType: order.type,
      patientId: order.patientId,
      requesterId: order.requesterId,
      recipientIds: to,
      channels: [NotificationChannel.IN_APP],
      context: { accessionNumber: order.accessionNumber, ...context },
      data: { orderId: order.id, orderType: order.type },
    });
  }
}
