import { matchSpecialtyKeys, specialtyStoredValues } from 'src/specialty/catalog/specialty-catalog.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { role_type, SubscriptionStatus } from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { ensurePatientProfile } from 'src/patient/ensure-patient-profile';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicSubscriptionEntity } from 'src/subscription/entity/clinic_subscription.entity';
import { SubscriptionRenewalService } from 'src/subscription/subscription-renewal.service';
import { SubscriptionLifecycleService } from 'src/subscription/subscription-lifecycle.service';
import { PlanService } from 'src/subscription/plan.service';

export const OWNER_ROLES = [
  role_type.CLINIC_OWNER,
  role_type.PHARMACY_OWNER,
  role_type.LAB_OWNER,
  role_type.RADIOLOGY_OWNER,
  role_type.HOSPITAL_OWNER,
] as const;

export interface PersonInput {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
}

const page = (p: any, s: any, max = 100) => {
  const pg = Math.max(1, Number(p) || 1);
  const size = Math.min(max, Math.max(1, Number(s) || 20));
  return { pg, size, offset: (pg - 1) * size };
};

/** Lists and actions over facilities, owners, doctors and admin accounts. */
@Injectable()
export class AdminDirectoryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly renewal: SubscriptionRenewalService,
    private readonly lifecycle: SubscriptionLifecycleService,
    private readonly plans: PlanService,
  ) {}

  // ─── Facilities ────────────────────────────────────────────────────────

  async listFacilities(params: {
    search?: string;
    type?: string;
    status?: string; // subscription status, or EXPIRING / SUSPENDED
    sort?: string;
    page?: number;
    pageSize?: number;
  }) {
    const { pg, size, offset } = page(params.page, params.pageSize);
    const where: string[] = [
      'c.parent_clinic_id IS NULL',
      'c.deleted_at IS NULL',
    ];
    const args: any[] = [];
    const add = (v: any) => {
      args.push(v);
      return `$${args.length}`;
    };
    if (params.search) {
      const p = add(`%${params.search}%`);
      where.push(`(c.name ILIKE ${p} OR c.subdomain ILIKE ${p} OR u.email ILIKE ${p} OR u."phoneNumber" ILIKE ${p}
                   OR (u."firstName" || ' ' || u."lastName") ILIKE ${p})`);
    }
    if (params.type) where.push(`c.facility_type = ${add(params.type)}`);
    if (params.status === 'EXPIRING') {
      where.push(`((s.status = 'ACTIVE' AND s.end_date BETWEEN now() AND now() + interval '30 days')
                   OR (s.status = 'TRIAL' AND s.trial_ends_at BETWEEN now() AND now() + interval '30 days'))`);
    } else if (params.status === 'SUSPENDED') {
      where.push(`c.status = 'SUSPENDED'`);
    } else if (params.status) {
      where.push(`s.status = ${add(params.status)}`);
    }
    const order =
      {
        name: 'c.name ASC',
        newest: 'c."createdAt" DESC',
        ending: 'COALESCE(s.end_date, s.trial_ends_at) ASC NULLS LAST',
      }[params.sort ?? 'newest'] ?? 'c."createdAt" DESC';

    const base = `
      FROM clinic c
      LEFT JOIN clinic_owner co ON co.id = c.owner_id
      LEFT JOIN "user" u ON u.id = co.user_id
      LEFT JOIN clinic_subscription s ON s.clinic_id = c.id
      LEFT JOIN subscription_plan pl ON pl.id = s.plan_id
      WHERE ${where.join(' AND ')}`;

    const [rows, [{ total }]] = await Promise.all([
      this.dataSource.query(
        `SELECT c.id, c.name, c.subdomain, c.facility_type AS "facilityType", c.status AS "facilityStatus",
                c."isActive", c."isVerified", c."createdAt", c."logoImageUrl",
                u.id AS "ownerUserId", u."firstName" AS "ownerFirstName", u."lastName" AS "ownerLastName",
                u.email AS "ownerEmail", u."phoneNumber" AS "ownerPhone",
                s.status AS "subscriptionStatus", s.end_date AS "endDate", s.trial_ends_at AS "trialEndsAt",
                s.grace_period_days AS "gracePeriodDays",
                pl.id AS "planId", pl.name AS "planName", pl.tier AS "planTier",
                (SELECT COUNT(*) FROM clinic_branch b WHERE b.clinic_id = c.id)::int AS branches,
                (SELECT COUNT(DISTINCT dba.doctor_id) FROM doctor_branch_associations dba
                   JOIN clinic_branch b ON b.id = dba.branch_id
                  WHERE b.clinic_id = c.id AND dba."isActive" = true)::int AS doctors,
                (SELECT COUNT(*) FROM subscription_payment sp WHERE sp.clinic_id = c.id AND sp.status = 'PENDING')::int AS "pendingRenewals"
         ${base} ORDER BY ${order} LIMIT ${size} OFFSET ${offset}`,
        args,
      ),
      this.dataSource.query(`SELECT COUNT(*)::int AS total ${base}`, args),
    ]);
    return { items: rows, total, page: pg, pageSize: size };
  }

  async getFacility(id: string) {
    const [facility] = await this.dataSource.query(
      `SELECT c.id, c.name, c.subdomain, c.description, c.facility_type AS "facilityType", c.type,
              c.status AS "facilityStatus", c."isActive", c."isVerified", c."verifiedAt", c."createdAt",
              c."logoImageUrl", c."maxBranches",
              u.id AS "ownerUserId", u."firstName" AS "ownerFirstName", u."lastName" AS "ownerLastName",
              u.email AS "ownerEmail", u."phoneNumber" AS "ownerPhone", u."lastLogin" AS "ownerLastLogin",
              (u.suspended_at IS NULL) AS "ownerActive", u.role AS "ownerRole"
         FROM clinic c
         LEFT JOIN clinic_owner co ON co.id = c.owner_id
         LEFT JOIN "user" u ON u.id = co.user_id
        WHERE c.id = $1 AND c.deleted_at IS NULL`,
      [id],
    );
    if (!facility) throw new NotFoundException('Facility not found');

    const [branches, doctors, departments, [stats]] = await Promise.all([
      this.dataSource.query(
        `SELECT id, wilaya, commune, address, "phoneNumber", email, "isActive", "isMainBranch", "createdAt"
           FROM clinic_branch WHERE clinic_id = $1 ORDER BY "isMainBranch" DESC, "createdAt"`,
        [id],
      ),
      this.dataSource.query(
        `SELECT DISTINCT ON (d.id) d.id, d.specialization, d."isVerified", d."ordreNumber",
                u."firstName", u."lastName", u.email, u."phoneNumber", COALESCE(b.commune, b.wilaya, b.address) AS "branchName"
           FROM doctor d
           JOIN "user" u ON u.id = d.user_id
           JOIN doctor_branch_associations dba ON dba.doctor_id = d.id AND dba."isActive" = true
           JOIN clinic_branch b ON b.id = dba.branch_id
          WHERE b.clinic_id = $1 ORDER BY d.id`,
        [id],
      ),
      this.dataSource.query(
        `SELECT id, name, facility_type AS "facilityType", "isActive" FROM clinic
          WHERE parent_clinic_id = $1 AND deleted_at IS NULL`,
        [id],
      ),
      this.dataSource.query(
        `SELECT
           (SELECT COUNT(*) FROM appointment a WHERE a.clinic_id = $1)::int AS appointments,
           (SELECT COUNT(*) FROM appointment a WHERE a.clinic_id = $1 AND a."createdAt" > now() - interval '30 days')::int AS "appointments30d",
           (SELECT COUNT(*) FROM clinic_staff cs WHERE cs.clinic_id = $1 AND cs.status = 'ACTIVE')::int AS staff`,
        [id],
      ),
    ]);

    const subscription = await this.dataSource
      .getRepository(ClinicSubscriptionEntity)
      .findOne({ where: { clinicId: id }, relations: ['plan'] });
    const effectivePlan = await this.lifecycle.resolveEffectivePlan(id, true);
    const overrides = await this.plans.getClinicOverrides(id);
    const payments = await this.renewal.listPayments({
      clinicId: id,
      pageSize: 50,
    });

    // A department has no plan of its own: it uses its facility's (shown, edited there).
    const [parent] = await this.dataSource.query(
      `SELECT p.id, p.name FROM clinic c JOIN clinic p ON p.id = c.parent_clinic_id WHERE c.id = $1`,
      [id],
    );

    return {
      ...facility,
      branches,
      doctors,
      departments,
      stats,
      inheritsFrom: parent ? { id: parent.id, name: parent.name } : null,
      subscription,
      effectivePlan,
      overrides,
      payments: payments.items,
    };
  }

  /** verify / unverify / suspend / reactivate */
  async setFacilityStatus(id: string, action: string) {
    const repo = this.dataSource.getRepository(ClinicEntity);
    const clinic = await repo.findOne({ where: { id } });
    if (!clinic) throw new NotFoundException('Facility not found');
    const subRepo = this.dataSource.getRepository(ClinicSubscriptionEntity);

    switch (action) {
      case 'verify':
        await repo.update(id, { isVerified: true, verifiedAt: new Date() });
        break;
      case 'unverify':
        await repo.update(id, { isVerified: false, verifiedAt: null as any });
        break;
      case 'suspend':
        await repo.update(id, { status: 'SUSPENDED', isActive: false });
        await subRepo.update(
          { clinicId: id },
          { status: SubscriptionStatus.CANCELLED, cancelledAt: new Date() },
        );
        break;
      case 'reactivate': {
        await repo.update(id, { status: 'ACTIVE', isActive: true });
        const sub = await subRepo.findOne({ where: { clinicId: id } });
        if (sub) {
          const now = new Date();
          sub.status =
            sub.endDate && new Date(sub.endDate) > now
              ? SubscriptionStatus.ACTIVE
              : sub.trialEndsAt && new Date(sub.trialEndsAt) > now
                ? SubscriptionStatus.TRIAL
                : SubscriptionStatus.EXPIRED;
          sub.cancelledAt = null;
          await subRepo.save(sub);
        }
        break;
      }
      default:
        throw new BadRequestException('Unknown action');
    }
    return this.getFacility(id);
  }

  /** Admin sets the subscription dates / grace directly (corrections). */
  async updateSubscription(
    clinicId: string,
    patch: {
      planId?: string;
      endDate?: string | null;
      trialEndsAt?: string | null;
      gracePeriodDays?: number;
      status?: SubscriptionStatus;
    },
  ) {
    if (patch.planId) {
      // Custom terms follow the facility to its new plan (unless the new plan
      // already has its own), so changing plan never silently drops them.
      const current = await this.dataSource
        .getRepository(ClinicSubscriptionEntity)
        .findOne({ where: { clinicId } });
      if (current && current.planId !== patch.planId) {
        await this.dataSource.query(
          `UPDATE clinic_plan_override SET plan_id = $3, updated_at = now()
            WHERE clinic_id = $1 AND plan_id = $2
              AND NOT EXISTS (SELECT 1 FROM clinic_plan_override WHERE clinic_id = $1 AND plan_id = $3)`,
          [clinicId, current.planId, patch.planId],
        );
      }
      await this.lifecycle.assignPlanToClinic(clinicId, patch.planId);
    }
    const repo = this.dataSource.getRepository(ClinicSubscriptionEntity);
    const sub = await repo.findOne({ where: { clinicId } });
    if (!sub) throw new NotFoundException('This facility has no subscription');
    if (patch.endDate !== undefined)
      sub.endDate = patch.endDate ? new Date(patch.endDate) : null;
    if (patch.trialEndsAt !== undefined)
      sub.trialEndsAt = patch.trialEndsAt ? new Date(patch.trialEndsAt) : null;
    if (patch.gracePeriodDays != null)
      sub.gracePeriodDays = Number(patch.gracePeriodDays);
    if (patch.status) sub.status = patch.status;
    await repo.save(sub);
    return repo.findOne({ where: { clinicId }, relations: ['plan'] });
  }

  // ─── Owners / users ────────────────────────────────────────────────────

  async listOwners(params: {
    search?: string;
    role?: string;
    page?: number;
    pageSize?: number;
  }) {
    const { pg, size, offset } = page(params.page, params.pageSize);
    const args: any[] = [OWNER_ROLES as unknown as string[]];
    // An owner is anyone who owns a facility — an account approved as owner while
    // it was already a patient or a doctor keeps that user.role.
    const where = [
      `(u.role = ANY($1) OR co.id IS NOT NULL OR EXISTS (SELECT 1 FROM facility_ownership fo WHERE fo.user_id = u.id AND fo.is_active = true))`,
    ];
    if (params.role) {
      const facilityType: Record<string, string> = {
        CLINIC_OWNER: 'CLINIC',
        PHARMACY_OWNER: 'PHARMACY',
        LAB_OWNER: 'LABORATORY',
        RADIOLOGY_OWNER: 'RADIOLOGY',
        HOSPITAL_OWNER: 'HOSPITAL',
      };
      args.push(params.role);
      const roleArg = `$${args.length}`;
      args.push(facilityType[params.role] ?? '__none__');
      const typeArg = `$${args.length}`;
      where.push(
        `(u.role = ${roleArg} OR EXISTS (SELECT 1 FROM facility_ownership fo JOIN clinic c ON c.id = fo.clinic_id
            WHERE fo.user_id = u.id AND fo.is_active = true AND c.facility_type = ${typeArg} AND c.parent_clinic_id IS NULL))`,
      );
    }
    if (params.search) {
      args.push(`%${params.search}%`);
      const p = `$${args.length}`;
      where.push(
        `(u.email ILIKE ${p} OR u."phoneNumber" ILIKE ${p} OR (u."firstName" || ' ' || u."lastName") ILIKE ${p})`,
      );
    }
    const base = `FROM "user" u LEFT JOIN clinic_owner co ON co.user_id = u.id WHERE ${where.join(' AND ')}`;
    const [items, [{ total }]] = await Promise.all([
      this.dataSource.query(
        `SELECT u.id, u."firstName", u."lastName", u.email, u."phoneNumber", u.role, (u.suspended_at IS NULL) AS "isActive",
                u."lastLogin", u."createdAt",
                co."maxClinics",
                (SELECT COALESCE(json_agg(json_build_object('id', c.id, 'name', c.name, 'facilityType', c.facility_type)), '[]')
                   FROM clinic c WHERE c.deleted_at IS NULL AND c.parent_clinic_id IS NULL
                    AND (c.owner_id = co.id OR c.id IN (SELECT fo.clinic_id FROM facility_ownership fo WHERE fo.user_id = u.id AND fo.is_active = true))) AS facilities
           ${base}
          ORDER BY u."createdAt" DESC LIMIT ${size} OFFSET ${offset}`,
        args,
      ),
      this.dataSource.query(`SELECT COUNT(*)::int AS total ${base}`, args),
    ]);
    return { items, total, page: pg, pageSize: size };
  }

  /**
   * Create an owner account (any facility type). The owner signs in with a
   * one-time code sent to the email/phone — no password is set here.
   * Pass a manager to run inside a caller's transaction.
   */
  async createOwnerAccount(
    input: PersonInput,
    role: role_type,
    opts: { businessLicense?: string | null; maxClinics?: number } = {},
    manager: EntityManager = this.dataSource.manager,
  ): Promise<UserEntity> {
    if (!(OWNER_ROLES as readonly role_type[]).includes(role)) {
      throw new BadRequestException('Not an owner role');
    }
    const email = input.email.trim().toLowerCase();
    const userRepo = manager.getRepository(UserEntity);
    const dup = await userRepo.findOne({
      where: [{ email }, { phoneNumber: input.phoneNumber }],
    });
    if (dup) {
      throw new ConflictException(
        dup.email === email
          ? 'An account with this email already exists'
          : 'An account with this phone number already exists',
      );
    }
    const user = await userRepo.save(
      userRepo.create({
        id: uuidv4(),
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        email,
        phoneNumber: input.phoneNumber,
        role,
        isActive: true,
        isEmailVerified: false,
      }),
    );
    await ensurePatientProfile(manager, user);
    const ownerRepo = manager.getRepository(ClinicOwnerEntity);
    await ownerRepo.save(
      ownerRepo.create({
        id: uuidv4(),
        userId: user.id,
        businessLicense:
          opts.businessLicense?.slice(0, 100) || 'AUTO_GENERATED_LICENSE',
        maxClinics: opts.maxClinics ?? 1,
        isVerified: true,
      }),
    );
    return user;
  }

  async updateOwner(userId: string, patch: { maxClinics?: number }) {
    const ownerRepo = this.dataSource.getRepository(ClinicOwnerEntity);
    const owner = await ownerRepo.findOne({ where: { userId } });
    if (!owner) throw new NotFoundException('Owner not found');
    if (patch.maxClinics != null)
      owner.maxClinics = Math.max(1, Number(patch.maxClinics));
    await ownerRepo.save(owner);
    return { userId, maxClinics: owner.maxClinics };
  }

  // ─── Admin accounts ────────────────────────────────────────────────────

  async listAdmins() {
    return this.dataSource.query(
      `SELECT id, "firstName", "lastName", email, "phoneNumber", role, (suspended_at IS NULL) AS "isActive", "lastLogin", "createdAt"
         FROM "user" WHERE role IN ('ADMIN','SUPER_ADMIN') ORDER BY "createdAt"`,
    );
  }

  async createAdmin(
    input: PersonInput,
    role: role_type.ADMIN | role_type.SUPER_ADMIN,
  ) {
    const repo = this.dataSource.getRepository(UserEntity);
    const email = input.email.trim().toLowerCase();
    const dup = await repo.findOne({
      where: [{ email }, { phoneNumber: input.phoneNumber }],
    });
    if (dup)
      throw new ConflictException(
        'An account with this email or phone already exists',
      );
    const user = await repo.save(
      repo.create({
        id: uuidv4(),
        firstName: input.firstName.trim(),
        lastName: input.lastName.trim(),
        email,
        phoneNumber: input.phoneNumber,
        role,
        isActive: true,
      }),
    );
    await ensurePatientProfile(this.dataSource.manager, user);
    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      phoneNumber: user.phoneNumber,
      role: user.role,
      isActive: user.isActive,
    };
  }

  // ─── Doctors ───────────────────────────────────────────────────────────

  async listDoctors(params: {
    search?: string;
    verified?: string;
    page?: number;
    pageSize?: number;
  }) {
    const { pg, size, offset } = page(params.page, params.pageSize);
    const args: any[] = [];
    const where: string[] = ['1=1'];
    if (params.verified === 'true' || params.verified === 'false') {
      args.push(params.verified === 'true');
      where.push(`d."isVerified" = $${args.length}`);
    }
    if (params.search) {
      args.push(`%${params.search}%`);
      const p = `$${args.length}`;
      where.push(`((u."firstName" || ' ' || u."lastName") ILIKE ${p} OR u.email ILIKE ${p}
                   OR u."phoneNumber" ILIKE ${p} OR d.specialization ILIKE ${p} OR d."ordreNumber" ILIKE ${p}
                   OR LOWER(d.specialization) = ANY($${args.length + 1}::text[]))`);
      args.push(matchSpecialtyKeys(params.search).flatMap((k) => specialtyStoredValues(k)));
    }
    const base = `FROM doctor d JOIN "user" u ON u.id = d.user_id WHERE ${where.join(' AND ')}`;
    const [items, [{ total }]] = await Promise.all([
      this.dataSource.query(
        `SELECT d.id, d.specialization, d."isVerified", d."verifiedAt", d."ordreNumber", d.rating, d."ratingCount",
                d."createdAt", u.id AS "userId", u."firstName", u."lastName", u.email, u."phoneNumber", (u.suspended_at IS NULL) AS "isActive",
                (SELECT COALESCE(json_agg(DISTINCT jsonb_build_object('id', c.id, 'name', c.name)), '[]')
                   FROM doctor_branch_associations dba
                   JOIN clinic_branch b ON b.id = dba.branch_id
                   JOIN clinic c ON c.id = b.clinic_id
                  WHERE dba.doctor_id = d.id AND dba."isActive" = true) AS facilities,
                (SELECT COUNT(*) FROM appointment a WHERE a.doctor_id = d.id
                   AND a."createdAt" > now() - interval '30 days')::int AS "appointments30d"
           ${base} ORDER BY d."createdAt" DESC LIMIT ${size} OFFSET ${offset}`,
        args,
      ),
      this.dataSource.query(`SELECT COUNT(*)::int AS total ${base}`, args),
    ]);
    return { items, total, page: pg, pageSize: size };
  }

  async setDoctorVerified(id: string, verified: boolean) {
    const res = await this.dataSource.query(
      `UPDATE doctor SET "isVerified" = $2, "verifiedAt" = CASE WHEN $2 THEN now() ELSE NULL END
        WHERE id = $1 RETURNING id, "isVerified", "verifiedAt"`,
      [id, verified],
    );
    const row = res?.[0]?.[0] ?? res?.[0];
    if (!row) throw new NotFoundException('Doctor not found');
    return row;
  }
}
