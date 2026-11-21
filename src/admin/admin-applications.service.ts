import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, Repository } from 'typeorm';
import {
  clinic_type,
  FacilityType,
  NotificationChannel,
  role_type,
  ROLE_TO_FACILITY_TYPE,
} from 'src/common/enum/all.enum';
import {
  ClinicApplication,
  ClinicApplicationStatus,
} from 'src/clinic_application/entity/clinic_application.entity';
import { ClinicService } from 'src/clinic/clinic.service';
import { UserEntity } from 'src/user/entity/user.entity';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { SubscriptionLifecycleService } from 'src/subscription/subscription-lifecycle.service';
import { SubscriptionRenewalService } from 'src/subscription/subscription-renewal.service';
import { SubscriptionPaymentMethod } from 'src/subscription/entity/subscription_payment.entity';
import { NotificationOrchestrator } from 'src/notification/services/notification-orchestrator.service';
import { EmailChannel } from 'src/notification/channels/email.channel';
import {
  notification_category,
  notification_priority,
} from 'src/common/enum/all.enum';
import { AdminDirectoryService } from './admin-directory.service';
import { ApproveApplicationDto } from './dto/admin.dto';

const FACILITY_TO_OWNER_ROLE: Record<string, role_type> = Object.fromEntries(
  Object.entries(ROLE_TO_FACILITY_TYPE).map(([role, ft]) => [
    ft,
    role as role_type,
  ]),
);

@Injectable()
export class AdminApplicationsService {
  private readonly logger = new Logger(AdminApplicationsService.name);

  constructor(
    @InjectRepository(ClinicApplication)
    private readonly appRepo: Repository<ClinicApplication>,
    private readonly dataSource: DataSource,
    private readonly directory: AdminDirectoryService,
    private readonly clinicService: ClinicService,
    private readonly lifecycle: SubscriptionLifecycleService,
    private readonly renewal: SubscriptionRenewalService,
    private readonly events: EventEmitter2,
    private readonly orchestrator: NotificationOrchestrator,
    private readonly email: EmailChannel,
  ) {}

  async list(params: {
    status?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    const pg = Math.max(1, Number(params.page) || 1);
    const size = Math.min(100, Math.max(1, Number(params.pageSize) || 20));
    const qb = this.appRepo
      .createQueryBuilder('a')
      .orderBy('a.createdAt', 'DESC')
      .skip((pg - 1) * size)
      .take(size);
    if (params.status)
      qb.andWhere('a.status = :status', { status: params.status });
    if (params.search) {
      qb.andWhere(
        '(a.clinicName ILIKE :q OR a.email ILIKE :q OR a.phone ILIKE :q OR a.licenseNumber ILIKE :q)',
        { q: `%${params.search}%` },
      );
    }
    const [items, total] = await qb.getManyAndCount();
    const counts = await this.appRepo
      .createQueryBuilder('a')
      .select('a.status', 'status')
      .addSelect('COUNT(*)::int', 'n')
      .groupBy('a.status')
      .getRawMany();
    return {
      items,
      total,
      page: pg,
      pageSize: size,
      counts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])),
    };
  }

  async get(id: string) {
    const app = await this.appRepo.findOne({ where: { id } });
    if (!app) throw new NotFoundException('Application not found');
    // Hint for the reviewer: does an account already use this email / phone?
    const existing = await this.dataSource.getRepository(UserEntity).findOne({
      where: [{ email: app.email.toLowerCase() }, { phoneNumber: app.phone }],
      select: ['id', 'email', 'phoneNumber', 'role', 'firstName', 'lastName'],
    });
    return { ...app, existingAccount: existing ?? null };
  }

  async subdomainAvailable(subdomain: string) {
    const [row] = await this.dataSource.query(
      `SELECT 1 FROM clinic WHERE lower(subdomain) = lower($1) LIMIT 1`,
      [subdomain],
    );
    return { subdomain, available: !row };
  }

  /**
   * Approve: owner account → facility (+ first branch) → subscription
   * (trial, or paid N months with a recorded payment) → tell the applicant.
   * Re-running after a partial failure reuses the owner created earlier.
   */
  async approve(id: string, adminId: string, dto: ApproveApplicationDto) {
    const app = await this.appRepo.findOne({ where: { id } });
    if (!app) throw new NotFoundException('Application not found');
    if (
      app.status === ClinicApplicationStatus.APPROVED &&
      app.createdClinicId
    ) {
      throw new BadRequestException('This application was already approved');
    }

    const facilityType = (dto.facility.facilityType ||
      app.facilityType ||
      FacilityType.CLINIC) as FacilityType;
    const role = FACILITY_TO_OWNER_ROLE[facilityType];
    if (!role)
      throw new BadRequestException(`Unknown facility type ${facilityType}`);

    const { available } = await this.subdomainAvailable(dto.facility.subdomain);
    if (!available)
      throw new ConflictException('This subdomain is already used');

    // 1. Owner account (reuse one created by an earlier, partially failed approval)
    const owner = await this.resolveOwner(app, dto, role);

    // 2. Facility + first branch (also creates the default TRIAL subscription)
    const f = dto.facility;
    const description =
      f.description?.trim() ||
      `${f.name} — ${[f.address, f.commune, f.wilaya].filter(Boolean).join(', ')}`;
    const clinic = await this.clinicService.createClinicWithFirstBranch(
      {
        name: f.name,
        description:
          description.length >= 10 ? description : `${description} — Shiffa`,
        type: (f.type as clinic_type) || clinic_type.GENERAL,
        subdomain: f.subdomain.toLowerCase(),
        licenseNumber: app.licenseNumber,
        firstBranch: {
          address: f.address,
          wilaya: f.wilaya,
          commune: f.commune,
          latitude: Number(f.latitude),
          longitude: Number(f.longitude),
          phoneNumber: f.phoneNumber || app.phone,
          email: f.email || app.email,
          isActive: true,
          isMainBranch: true,
        } as any,
      } as any,
      { user: { sub: owner.id, role } } as any,
    );

    // The clinic.created listener creates the subscription asynchronously:
    // wait for it, and only create it ourselves if it never shows up.
    await this.waitForSubscription(clinic.id, facilityType);

    // 3. Plan + paid period
    if (dto.planId)
      await this.lifecycle.assignPlanToClinic(clinic.id, dto.planId);
    if (dto.subscription?.mode === 'PAID') {
      await this.renewal.recordPayment(clinic.id, adminId, {
        months: Number(dto.subscription.months) || 12,
        amountDZD: dto.subscription.amountDZD ?? undefined,
        method:
          dto.subscription.method ?? SubscriptionPaymentMethod.BANK_TRANSFER,
        reference: dto.subscription.reference,
        notes: `Application ${app.id}`,
      });
    }

    // 4. Close the application
    app.status = ClinicApplicationStatus.APPROVED;
    app.reviewedById = adminId;
    app.reviewedAt = new Date();
    app.rejectionReason = null;
    app.createdOwnerId = owner.id;
    app.createdClinicId = clinic.id;
    await this.appRepo.save(app);

    // 5. Tell the applicant
    await this.notifyApplicant(owner.id, owner.email, 'approved', {
      clinicName: f.name,
    });

    return { application: app, ownerId: owner.id, clinicId: clinic.id };
  }

  async reject(id: string, adminId: string, reason: string) {
    const app = await this.appRepo.findOne({ where: { id } });
    if (!app) throw new NotFoundException('Application not found');
    if (app.status === ClinicApplicationStatus.APPROVED) {
      throw new BadRequestException(
        'An approved application cannot be rejected',
      );
    }
    app.status = ClinicApplicationStatus.REJECTED;
    app.reviewedById = adminId;
    app.reviewedAt = new Date();
    app.rejectionReason = reason?.trim() || null;
    await this.appRepo.save(app);
    // No account exists yet: the applicant hears back by email only.
    await this.emailApplicant(app.email, {
      title: 'Votre demande Shiffa',
      message:
        `Merci pour votre intérêt pour Shiffa. Votre demande pour ${app.clinicName} n'a pas pu être validée` +
        (app.rejectionReason ? ` : ${app.rejectionReason}` : '.') +
        " Vous pouvez nous contacter pour plus d'informations.",
    });
    this.logger.log(`Application ${id} rejected by ${adminId}`);
    return app;
  }

  async reopen(id: string) {
    const app = await this.appRepo.findOne({ where: { id } });
    if (!app) throw new NotFoundException('Application not found');
    if (app.status !== ClinicApplicationStatus.REJECTED) {
      throw new BadRequestException(
        'Only a rejected application can be reopened',
      );
    }
    app.status = ClinicApplicationStatus.PENDING;
    app.rejectionReason = null;
    return this.appRepo.save(app);
  }

  private async waitForSubscription(
    clinicId: string,
    facilityType: FacilityType,
  ) {
    for (let i = 0; i < 20; i++) {
      if (await this.lifecycle.getSubscription(clinicId)) return;
      await new Promise((r) => setTimeout(r, 150));
    }
    await this.lifecycle
      .handleClinicCreated({ clinicId, facilityType })
      .catch(() => undefined);
  }

  private async resolveOwner(
    app: ClinicApplication,
    dto: ApproveApplicationDto,
    role: role_type,
  ) {
    const email = dto.owner.email.trim().toLowerCase();
    const users = this.dataSource.getRepository(UserEntity);
    const existing =
      (app.createdOwnerId &&
        (await users.findOne({ where: { id: app.createdOwnerId } }))) ||
      (await users.findOne({ where: { email } }));
    if (existing) {
      const owner = await this.dataSource
        .getRepository(ClinicOwnerEntity)
        .findOne({ where: { userId: existing.id }, relations: ['clinics'] });
      const reusable =
        existing.role === role && owner && (owner.clinics?.length ?? 0) === 0;
      if (!reusable) {
        throw new ConflictException(
          'An account with this email already exists. Use another email, or attach the facility to that owner from the Owners page.',
        );
      }
      app.createdOwnerId = existing.id;
      await this.appRepo.save(app);
      return existing;
    }
    const user = await this.directory.createOwnerAccount(dto.owner, role, {
      businessLicense: app.licenseNumber,
    });
    app.createdOwnerId = user.id;
    await this.appRepo.save(app);
    return user;
  }

  private async notifyApplicant(
    userId: string,
    email: string,
    kind: 'approved',
    context: Record<string, any>,
  ) {
    const fr = {
      approved: {
        title: 'Votre établissement est prêt sur Shiffa',
        message:
          `Votre demande pour ${context.clinicName} a été acceptée. ` +
          'Connectez-vous avec votre e-mail ou votre numéro de téléphone : un code de connexion vous sera envoyé.',
      },
    }[kind];
    try {
      await this.orchestrator.dispatch({
        type: `application.${kind}`,
        category: notification_category.SYSTEM_UPDATE,
        recipientIds: [userId],
        channels: [NotificationChannel.IN_APP],
        title: fr.title,
        message: fr.message,
        data: { link: '/' },
        priority: notification_priority.HIGH,
      });
    } catch (e) {
      this.logger.warn(
        `Applicant in-app notification failed: ${(e as Error).message}`,
      );
    }
    await this.emailApplicant(email, fr);
  }

  private async emailApplicant(
    email: string,
    msg: { title: string; message: string },
  ) {
    try {
      const res = await this.email.send({
        userId: 'applicant',
        email,
        title: msg.title,
        message: msg.message,
        category: notification_category.SYSTEM_UPDATE,
      });
      if (!res.success)
        this.logger.warn(`Applicant email not sent: ${res.error}`);
    } catch (e) {
      this.logger.warn(`Applicant email failed: ${(e as Error).message}`);
    }
  }
}
