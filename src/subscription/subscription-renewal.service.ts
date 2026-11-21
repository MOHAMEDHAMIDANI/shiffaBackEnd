import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, Repository } from 'typeorm';
import { NotificationChannel, staff_role_type } from 'src/common/enum/all.enum';
import { StorageService } from 'src/storage/storage.service';
import { NOTIFICATION_EVENTS } from 'src/notification/events/notification-events';
import { ClinicSubscriptionEntity } from './entity/clinic_subscription.entity';
import {
  SubscriptionPaymentEntity,
  SubscriptionPaymentMethod,
  SubscriptionPaymentStatus,
} from './entity/subscription_payment.entity';
import { SubscriptionLifecycleService } from './subscription-lifecycle.service';

const RECEIPT_BUCKET = 'invoice';
const RECEIPT_FOLDER = 'subscription-receipts';

export interface RenewalRequestInput {
  months: number;
  method?: SubscriptionPaymentMethod;
  reference?: string | null;
  notes?: string | null;
}

export interface RecordPaymentInput extends RenewalRequestInput {
  amountDZD?: number | null;
}

/**
 * Subscription renewals: a facility sends a renewal request (PENDING payment,
 * optionally with a receipt), a platform admin confirms it — which extends the
 * subscription — or rejects it. Admins can also record a payment directly.
 */
@Injectable()
export class SubscriptionRenewalService {
  private readonly logger = new Logger(SubscriptionRenewalService.name);

  constructor(
    @InjectRepository(SubscriptionPaymentEntity)
    private readonly paymentRepo: Repository<SubscriptionPaymentEntity>,
    @InjectRepository(ClinicSubscriptionEntity)
    private readonly subscriptionRepo: Repository<ClinicSubscriptionEntity>,
    private readonly lifecycle: SubscriptionLifecycleService,
    private readonly storage: StorageService,
    private readonly config: ConfigService,
    private readonly events: EventEmitter2,
    private readonly dataSource: DataSource,
  ) {}

  // ─── Facility side ─────────────────────────────────────────────────────

  /**
   * The facility whose subscription the user manages — resolved the same way
   * as the profile (so the banner and the renew page talk about the same
   * facility), and only for owners / clinic admins of that facility.
   */
  async resolveManagedClinicId(
    user: any,
    requestedClinicId?: string | null,
  ): Promise<string> {
    const userId: string = user?.sub ?? user?.id;
    let clinicId = requestedClinicId || null;
    if (!clinicId) {
      const ctx = await this.lifecycle.resolveClinicIdAndSubscription(
        user?.activeFacilityId ?? null,
        null,
        null,
        { ...user, id: userId },
      );
      clinicId = ctx.subscription?.clinicId ?? ctx.clinicId;
    }
    if (!clinicId)
      throw new NotFoundException('No facility found for this account');

    // Child facilities (internal departments) renew through their parent.
    const [row] = await this.dataSource.query(
      `SELECT COALESCE(parent_clinic_id, id) AS root FROM clinic WHERE id = $1 AND deleted_at IS NULL`,
      [clinicId],
    );
    if (!row) throw new NotFoundException('Facility not found');
    clinicId = row.root as string;

    if (await this.canManage(userId, clinicId)) return clinicId;
    throw new ForbiddenException(
      'Only the facility owner or an administrator can renew the subscription',
    );
  }

  private async canManage(userId: string, clinicId: string): Promise<boolean> {
    const [row] = await this.dataSource.query(
      `SELECT
         EXISTS (SELECT 1 FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id
                 WHERE c.id = $2 AND co.user_id = $1)
      OR EXISTS (SELECT 1 FROM clinic c WHERE c.id = $2 AND c.solo_doctor_user_id = $1)
      OR EXISTS (SELECT 1 FROM facility_ownership fo
                 WHERE fo.clinic_id = $2 AND fo.user_id = $1 AND fo.is_active = true)
      OR EXISTS (SELECT 1 FROM clinic_staff cs
                 WHERE cs.clinic_id = $2 AND cs.user_id = $1
                   AND cs.role = $3 AND cs.status = 'ACTIVE') AS ok`,
      [userId, clinicId, staff_role_type.CLINIC_ADMIN],
    );
    return !!row?.ok;
  }

  async getRenewalInfo(clinicId: string) {
    const sub = await this.subscriptionRepo.findOne({
      where: { clinicId },
      relations: ['plan'],
    });
    if (!sub)
      throw new NotFoundException('This facility has no subscription yet');

    const plan = await this.lifecycle.resolveEffectivePlan(clinicId, true);
    const yearlyPrice = Number(plan?.yearlyPriceDZD ?? 0);
    const [clinic] = await this.dataSource.query(
      `SELECT id, name, facility_type AS "facilityType" FROM clinic WHERE id = $1`,
      [clinicId],
    );

    const pending = await this.paymentRepo.findOne({
      where: { clinicId, status: SubscriptionPaymentStatus.PENDING },
    });
    const history = await this.paymentRepo.find({
      where: { clinicId },
      order: { createdAt: 'DESC' },
      take: 10,
    });

    return {
      clinic,
      subscription: {
        status: sub.status,
        startDate: sub.startDate,
        endDate: sub.endDate,
        trialEndsAt: sub.trialEndsAt,
        gracePeriodDays: sub.gracePeriodDays,
      },
      plan: plan
        ? {
            id: plan.id,
            name: plan.name,
            tier: plan.tier,
            yearlyPriceDZD: yearlyPrice,
          }
        : null,
      /** Monthly price used to quote 1/3/6/12-month renewals */
      monthlyPriceDZD: Math.round(yearlyPrice / 12),
      renewalStartsAt: this.lifecycle.renewalStartFor(sub),
      paymentInstructions: this.paymentInstructions(),
      pendingRequest: pending ? await this.withReceiptUrl(pending) : null,
      history: history.map((p) => this.publicPayment(p)),
    };
  }

  async createRenewalRequest(
    clinicId: string,
    userId: string,
    input: RenewalRequestInput,
    receipt?: Express.Multer.File,
  ) {
    const months = Number(input.months);
    if (![1, 3, 6, 12, 24].includes(months)) {
      throw new BadRequestException('months must be one of 1, 3, 6, 12, 24');
    }
    const method = input.method ?? SubscriptionPaymentMethod.BANK_TRANSFER;
    if (!Object.values(SubscriptionPaymentMethod).includes(method)) {
      throw new BadRequestException('Unknown payment method');
    }
    const existing = await this.paymentRepo.findOne({
      where: { clinicId, status: SubscriptionPaymentStatus.PENDING },
    });
    if (existing) {
      throw new ConflictException(
        'A renewal request is already waiting for confirmation',
      );
    }

    const sub = await this.subscriptionRepo.findOne({ where: { clinicId } });
    if (!sub)
      throw new NotFoundException('This facility has no subscription yet');
    const plan = await this.lifecycle.resolveEffectivePlan(clinicId, true);
    const amount = Math.round(
      (Number(plan?.yearlyPriceDZD ?? 0) / 12) * months,
    );

    let receiptKey: string | null = null;
    if (receipt) {
      this.assertReceipt(receipt);
      const up = await this.storage.uploadFile(receipt, {
        bucket: RECEIPT_BUCKET,
        folder: `${RECEIPT_FOLDER}/${clinicId}`,
      });
      receiptKey = up.path;
    }

    let saved: SubscriptionPaymentEntity;
    try {
      saved = await this.paymentRepo.save(
        this.paymentRepo.create({
          clinicId,
          planId: sub.planId,
          months,
          amountDZD: amount,
          method,
          reference: input.reference?.toString().slice(0, 120) || null,
          notes: input.notes?.toString().slice(0, 2000) || null,
          receiptUrl: receiptKey,
          status: SubscriptionPaymentStatus.PENDING,
          requestedById: userId,
        }),
      );
    } catch (e) {
      // the request was not recorded: don't leave its receipt behind
      if (receiptKey) await this.storage.deleteExactFile(RECEIPT_BUCKET, receiptKey).catch(() => undefined);
      throw e;
    }

    this.events.emit('admin.alert', {
      kind: 'renewal_requested',
      context: { clinicId, months, amount },
    });
    return this.withReceiptUrl(saved);
  }

  async cancelOwnRequest(clinicId: string, paymentId: string) {
    const p = await this.paymentRepo.findOne({
      where: { id: paymentId, clinicId },
    });
    if (!p) throw new NotFoundException('Request not found');
    if (p.status !== SubscriptionPaymentStatus.PENDING) {
      throw new BadRequestException('Only a pending request can be cancelled');
    }
    p.status = SubscriptionPaymentStatus.CANCELLED;
    return this.publicPayment(await this.paymentRepo.save(p));
  }

  // ─── Admin side ────────────────────────────────────────────────────────

  async listPayments(params: {
    status?: string;
    clinicId?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    const page = Math.max(1, Number(params.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20));
    const qb = this.paymentRepo
      .createQueryBuilder('p')
      .leftJoin('p.clinic', 'c')
      .leftJoin('p.plan', 'pl')
      .addSelect([
        'c.id',
        'c.name',
        'c.facilityType',
        'pl.id',
        'pl.name',
        'pl.tier',
      ])
      .orderBy('p.createdAt', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize);
    if (params.status)
      qb.andWhere('p.status = :status', { status: params.status });
    if (params.clinicId)
      qb.andWhere('p.clinicId = :cid', { cid: params.clinicId });
    if (params.search) {
      qb.andWhere('(c.name ILIKE :q OR p.reference ILIKE :q)', {
        q: `%${params.search}%`,
      });
    }
    const [rows, total] = await qb.getManyAndCount();
    const items = await Promise.all(rows.map((r) => this.withReceiptUrl(r)));
    return { items, total, page, pageSize };
  }

  async confirmPayment(
    paymentId: string,
    adminId: string,
    patch?: { months?: number; amountDZD?: number; notes?: string },
  ) {
    const result = await this.dataSource.transaction(async (m) => {
      const repo = m.getRepository(SubscriptionPaymentEntity);
      const p = await repo.findOne({
        where: { id: paymentId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!p) throw new NotFoundException('Payment not found');
      if (p.status !== SubscriptionPaymentStatus.PENDING) {
        throw new BadRequestException(
          `Payment is already ${p.status.toLowerCase()}`,
        );
      }
      if (patch?.months) p.months = Number(patch.months);
      if (patch?.amountDZD != null) p.amountDZD = Number(patch.amountDZD);
      if (patch?.notes) p.notes = patch.notes;

      const ext = await this.lifecycle.extendSubscription(
        p.clinicId,
        p.months,
        m,
      );
      p.status = SubscriptionPaymentStatus.CONFIRMED;
      p.periodStart = ext.periodStart;
      p.periodEnd = ext.periodEnd;
      p.confirmedById = adminId;
      p.confirmedAt = new Date();
      return repo.save(p);
    });
    await this.notifyOwnersRenewed(result.clinicId, result.periodEnd);
    return this.withReceiptUrl(result);
  }

  async rejectPayment(paymentId: string, adminId: string, reason: string) {
    if (!reason?.trim()) throw new BadRequestException('A reason is required');
    const p = await this.paymentRepo.findOne({ where: { id: paymentId } });
    if (!p) throw new NotFoundException('Payment not found');
    if (p.status !== SubscriptionPaymentStatus.PENDING) {
      throw new BadRequestException(
        `Payment is already ${p.status.toLowerCase()}`,
      );
    }
    p.status = SubscriptionPaymentStatus.REJECTED;
    p.rejectionReason = reason.trim().slice(0, 2000);
    p.confirmedById = adminId;
    p.confirmedAt = new Date();
    const saved = await this.paymentRepo.save(p);
    await this.notifyOwners(p.clinicId, 'subscription.renewal.rejected', {
      reason: p.rejectionReason,
    });
    return this.withReceiptUrl(saved);
  }

  /** Admin records a payment received directly — extends right away. */
  async recordPayment(
    clinicId: string,
    adminId: string,
    input: RecordPaymentInput,
  ) {
    const months = Number(input.months);
    const saved = await this.dataSource.transaction(async (m) => {
      const sub = await m
        .getRepository(ClinicSubscriptionEntity)
        .findOne({ where: { clinicId } });
      if (!sub)
        throw new NotFoundException('This facility has no subscription yet');
      const ext = await this.lifecycle.extendSubscription(clinicId, months, m);
      let amount = input.amountDZD;
      if (amount == null) {
        const plan = await this.lifecycle.resolveEffectivePlan(clinicId, true);
        amount = Math.round((Number(plan?.yearlyPriceDZD ?? 0) / 12) * months);
      }
      const repo = m.getRepository(SubscriptionPaymentEntity);
      return repo.save(
        repo.create({
          clinicId,
          planId: sub.planId,
          months,
          amountDZD: Number(amount) || 0,
          method: input.method ?? SubscriptionPaymentMethod.CASH,
          reference: input.reference || null,
          notes: input.notes || null,
          status: SubscriptionPaymentStatus.CONFIRMED,
          periodStart: ext.periodStart,
          periodEnd: ext.periodEnd,
          requestedById: adminId,
          confirmedById: adminId,
          confirmedAt: new Date(),
        }),
      );
    });
    await this.notifyOwnersRenewed(clinicId, saved.periodEnd);
    return this.publicPayment(saved);
  }

  async countPending(): Promise<number> {
    return this.paymentRepo.count({
      where: { status: SubscriptionPaymentStatus.PENDING },
    });
  }

  // ─── Helpers ───────────────────────────────────────────────────────────

  async ownerUserIds(clinicId: string): Promise<string[]> {
    const rows: { user_id: string }[] = await this.dataSource.query(
      `SELECT co.user_id FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE c.id = $1
       UNION
       SELECT fo.user_id FROM facility_ownership fo WHERE fo.clinic_id = $1 AND fo.is_active = true
       UNION
       SELECT c.solo_doctor_user_id FROM clinic c WHERE c.id = $1 AND c.solo_doctor_user_id IS NOT NULL`,
      [clinicId],
    );
    return rows.map((r) => r.user_id);
  }

  private async notifyOwnersRenewed(clinicId: string, endDate: Date | null) {
    await this.notifyOwners(
      clinicId,
      NOTIFICATION_EVENTS.SUBSCRIPTION_RENEWED,
      {
        endDate: endDate ? new Date(endDate).toISOString().slice(0, 10) : '',
      },
    );
  }

  private async notifyOwners(
    clinicId: string,
    eventName: string,
    context: Record<string, any>,
  ) {
    try {
      const recipientIds = await this.ownerUserIds(clinicId);
      if (!recipientIds.length) return;
      const [clinic] = await this.dataSource.query(
        `SELECT name FROM clinic WHERE id = $1`,
        [clinicId],
      );
      this.events.emit(eventName, {
        eventName,
        clinicId,
        recipientIds,
        channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        context: { clinicName: clinic?.name, ...context },
        data: { link: '/Subscription/Renew' },
      });
    } catch (e) {
      this.logger.warn(
        `${eventName} notification failed for ${clinicId}: ${(e as Error).message}`,
      );
    }
  }

  private paymentInstructions() {
    const get = (k: string) => this.config.get<string>(k) || null;
    return {
      beneficiary: get('SUBSCRIPTION_PAYMENT_BENEFICIARY'),
      bankName: get('SUBSCRIPTION_PAYMENT_BANK'),
      rib: get('SUBSCRIPTION_PAYMENT_RIB'),
      ccp: get('SUBSCRIPTION_PAYMENT_CCP'),
      phone: get('SUBSCRIPTION_SUPPORT_PHONE'),
      email: get('SUBSCRIPTION_SUPPORT_EMAIL'),
    };
  }

  private assertReceipt(file: Express.Multer.File) {
    const ok = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (!ok.includes(file.mimetype)) {
      throw new BadRequestException(
        'Receipt must be a PDF or an image (JPG, PNG, WEBP)',
      );
    }
    if (file.size > 8 * 1024 * 1024) {
      throw new BadRequestException('Receipt is larger than 8 MB');
    }
  }

  private publicPayment(p: SubscriptionPaymentEntity) {
    const { receiptUrl, ...rest } = p;
    return { ...rest, hasReceipt: !!receiptUrl };
  }

  /** Receipts live in a private bucket; hand out a short-lived signed link. */
  private async withReceiptUrl(p: SubscriptionPaymentEntity) {
    const base = this.publicPayment(p);
    if (!p.receiptUrl) return { ...base, receiptLink: null };
    try {
      const receiptLink = await this.storage.getSignedDownloadUrl(
        RECEIPT_BUCKET,
        p.receiptUrl,
        900,
      );
      return { ...base, receiptLink };
    } catch {
      return { ...base, receiptLink: null };
    }
  }
}
