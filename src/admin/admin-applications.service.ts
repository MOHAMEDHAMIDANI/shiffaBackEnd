import { resolveSpecialty } from 'src/specialty/catalog/specialty-catalog.service';
import { ModuleRef } from '@nestjs/core';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { v4 as uuidv4 } from 'uuid';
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
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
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

/** Internal departments a clinic or hospital can get on approval (child facilities). */
const DEPARTMENT_TYPES = ['LABORATORY', 'RADIOLOGY', 'PHARMACY'] as const;
const DEPARTMENT_LABELS: Record<string, string> = { LABORATORY: 'Laboratoire', RADIOLOGY: 'Radiologie', PHARMACY: 'Pharmacie' };
/** Default opening days of a new facility: Sunday to Thursday (site's day ids). */
const DEFAULT_OPEN_DAYS = ['dim', 'lun', 'mar', 'mer', 'jeu'];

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
    private readonly moduleRef?: ModuleRef,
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
        '(a.clinicName ILIKE :q OR a.email ILIKE :q OR a.phone ILIKE :q OR a.licenseNumber ILIKE :q OR a.ownerEmail ILIKE :q OR a.ownerPhone ILIKE :q OR a.ownerLastName ILIKE :q)',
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
    const where = [
      ...(app.ownerEmail ? [{ email: app.ownerEmail.toLowerCase() }] : []),
      ...(app.ownerPhone ? [{ phoneNumber: app.ownerPhone }] : []),
      ...(app.email ? [{ email: app.email.toLowerCase() }] : []),
      ...(app.phone ? [{ phoneNumber: app.phone }] : []),
    ];
    // An empty where would match any user
    const existing = where.length
      ? await this.dataSource.getRepository(UserEntity).findOne({
          where,
          select: ['id', 'email', 'phoneNumber', 'role', 'firstName', 'lastName'],
        })
      : null;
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
          phoneNumber: f.phoneNumber || app.phone || dto.owner.phoneNumber,
          email: f.email || app.email || dto.owner.email,
          openDays: DEFAULT_OPEN_DAYS,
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

    // 3b. The owner is the clinic's doctor (always asked for a SOLO plan): his owner session is
    //     then also his doctor session (one portal) and a solo clinic has no "Doctors" page.
    if ((facilityType === FacilityType.CLINIC || facilityType === FacilityType.HOSPITAL) && this.moduleRef) {
      const isSolo = dto.planId
        ? (await this.dataSource.query(`SELECT tier FROM subscription_plan WHERE id = $1`, [dto.planId]))[0]?.tier === 'SOLO'
        : (await this.dataSource.query(
            `SELECT p.tier FROM clinic_subscription s JOIN subscription_plan p ON p.id = s.plan_id WHERE s.clinic_id = $1`,
            [clinic.id],
          ))[0]?.tier === 'SOLO';
      if (dto.ownerIsDoctor ?? isSolo) {
        await this.makeOwnerDoctor(owner.id, clinic.id, dto.ownerSpecialization).catch((e) =>
          this.logger.warn(`owner not added as doctor: ${(e as Error).message}`),
        );
      }
    }

    // 4. Ready to work: verified (an admin checked it) + the departments chosen in the plan
    await this.dataSource.getRepository(ClinicEntity).update({ id: clinic.id }, { isVerified: true } as any);
    const { created: departmentsCreated, skipped: departmentsSkipped } = await this.createDepartments(
      clinic.id,
      owner.id,
      f.name,
      facilityType,
      dto.departments ?? (Array.isArray(app.departments) ? (app.departments as any[]).map((d) => d?.type) : []),
    );

    // 5. Close the application
    app.status = ClinicApplicationStatus.APPROVED;
    app.reviewedById = adminId;
    app.reviewedAt = new Date();
    app.rejectionReason = null;
    app.createdOwnerId = owner.id;
    app.createdClinicId = clinic.id;
    await this.appRepo.save(app);
    this.events.emit('admin.refresh', { kind: 'application_approved', id: app.id });

    // 6. Tell the applicant
    await this.notifyApplicant(owner.id, owner.email, 'approved', {
      clinicName: f.name,
      firstName: owner.firstName,
      lastName: owner.lastName,
      phone: owner.phoneNumber,
      email: owner.email,
      reused: !!(owner as any).reused,
      hasPassword: !!(owner as any).passwordSetAt,
      departments: departmentsCreated.map((d) => DEPARTMENT_LABELS[d] ?? d),
    });

    return { application: app, ownerId: owner.id, clinicId: clinic.id, departmentsCreated, departmentsSkipped };
  }

  /**
   * Creates the internal departments (child facilities) of a clinic or hospital. Runs after the
   * subscription and plan exist (createChildFacility checks both). A refusal, e.g. the plan's
   * limit, never fails the approval: it is reported to the admin instead.
   */
  private async createDepartments(
    clinicId: string,
    ownerId: string,
    clinicName: string,
    facilityType: FacilityType,
    requested: unknown[],
  ): Promise<{ created: string[]; skipped: { type: string; reason: string }[] }> {
    const created: string[] = [];
    const skipped: { type: string; reason: string }[] = [];
    if (facilityType !== FacilityType.CLINIC && facilityType !== FacilityType.HOSPITAL) return { created, skipped };
    const types = [...new Set(requested.map((t) => String(t ?? '').toUpperCase()))].filter((t) =>
      (DEPARTMENT_TYPES as readonly string[]).includes(t),
    );
    if (!types.length) return { created, skipped };
    const main = await this.dataSource
      .getRepository(ClinicBranchEntity)
      .findOne({ where: { clinicId, isMainBranch: true } as any });
    for (const type of types) {
      try {
        await this.clinicService.createChildFacility(clinicId, ownerId, {
          name: `${clinicName} — ${DEPARTMENT_LABELS[type]}`.slice(0, 255),
          facilityType: type as FacilityType,
          parentBranchId: main?.id,
        });
        created.push(type);
      } catch (e) {
        skipped.push({ type, reason: (e as Error)?.message || 'error' });
        this.logger.warn(`Department ${type} not created for clinic ${clinicId}: ${(e as Error)?.message}`);
      }
    }
    return { created, skipped };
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
    this.events.emit('admin.refresh', { kind: 'application_rejected', id: app.id });
    // No account exists yet: the applicant hears back by email only.
    await this.emailApplicant(app.ownerEmail || app.email || '', {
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

  /**
   * The owner becomes a doctor of his clinic (same account): doctor profile + active link to the
   * clinic's main branch. Used at approval (SOLO) and from the admin owner page.
   */
  async makeOwnerDoctor(ownerUserId: string, clinicId: string, specialization?: string | null) {
    const [branch] = await this.dataSource.query(
      `SELECT id FROM clinic_branch WHERE clinic_id = $1 ORDER BY "isMainBranch" DESC, "createdAt" ASC LIMIT 1`,
      [clinicId],
    );
    if (!branch) throw new BadRequestException('This clinic has no branch');
    // Loaded on use: the doctor module pulls ESM-only packages the unit tests do not load.
    const { DoctorService } = await import('src/doctor/doctor.service');
    const doctors: any = this.moduleRef?.get(DoctorService, { strict: false });
    if (!doctors) throw new BadRequestException('Doctor service unavailable');
    return doctors.registerSelf(ownerUserId, {
      primaryBranchId: branch.id,
      branchIds: [],
      specialization: resolveSpecialty(specialization) ?? 'GENERAL_MEDICINE',
    } as any);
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

  /**
   * The owner account. An account that already exists with this e-mail or phone (a patient,
   * a doctor, an owner of another facility…) is reused as it is: its role does not change, the
   * new facility becomes one more space it can switch to (facility_ownership). Otherwise a new
   * owner account is created. Re-running after a partial failure reuses the owner created then.
   */
  private async resolveOwner(
    app: ClinicApplication,
    dto: ApproveApplicationDto,
    role: role_type,
  ): Promise<UserEntity & { reused?: boolean }> {
    const email = dto.owner.email.trim().toLowerCase();
    const phone = dto.owner.phoneNumber?.trim();
    const users = this.dataSource.getRepository(UserEntity);
    const existing =
      (app.createdOwnerId && (await users.findOne({ where: { id: app.createdOwnerId } }))) ||
      (await users.findOne({ where: phone ? [{ email }, { phoneNumber: phone }] : [{ email }] }));

    if (existing) {
      if (existing.suspendedAt) {
        throw new ConflictException('The existing account for this e-mail / phone is suspended.');
      }
      const owners = this.dataSource.getRepository(ClinicOwnerEntity);
      const owner = await owners.findOne({ where: { userId: existing.id }, relations: ['clinics'] });
      if (!owner) {
        await owners.save(
          owners.create({
            id: uuidv4(),
            userId: existing.id,
            businessLicense: app.licenseNumber?.slice(0, 100) || 'AUTO_GENERATED_LICENSE',
            maxClinics: 1,
            isVerified: true,
          }),
        );
      } else if ((owner.clinics?.length ?? 0) >= owner.maxClinics) {
        // Approving a new facility for this person is the admin's decision: make room for it.
        owner.maxClinics = (owner.clinics?.length ?? 0) + 1;
        await owners.save(owner);
      }
      app.createdOwnerId = existing.id;
      await this.appRepo.save(app);
      return Object.assign(existing, { reused: existing.role !== role });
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
        message: [
          `Votre demande pour ${context.clinicName} a été acceptée : votre espace est créé${
            context.departments?.length ? `, avec ${context.departments.join(', ')}` : ''
          }.`,
          context.reused
            ? "L'établissement a été ajouté à votre compte Shiffa existant : connectez-vous comme d'habitude puis choisissez-le parmi vos espaces."
            : 'Pour vous connecter sur shiffa.online (ou l’application) :',
          context.reused
            ? ''
            : context.hasPassword
              ? `• avec votre e-mail ${context.email} et votre mot de passe ;`
              : `• choisissez la connexion par téléphone et saisissez exactement : Nom « ${context.lastName} », Prénom « ${context.firstName} », téléphone ${context.phone}. Un code vous est envoyé par e-mail${context.email ? ` (${context.email})` : ''}.`,
          context.reused ? '' : 'Vous pourrez ensuite définir un mot de passe dans vos paramètres.',
          'Pour commencer : ajoutez vos médecins et leurs horaires. Le guide « Bien démarrer » vous accompagne étape par étape.',
        ]
          .filter(Boolean)
          .join('\n'),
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
    if (!email) return;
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
