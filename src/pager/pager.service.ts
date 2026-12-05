import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PgBoss } from 'pg-boss';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { NotificationGateway } from 'src/notification/notification.gateway';
import { NotificationChannel, notification_category, notification_priority } from 'src/common/enum/all.enum';
import { PageAlertEntity, PagePriority, PageTargetKind } from './page-alert.entity';

export interface CreatePageInput {
  clinicId: string;
  branchId?: string | null;
  serviceId?: string | null;
  patientId?: string | null;
  bedId?: string | null;
  admissionId?: string | null;
  location?: string | null;
  priority?: PagePriority;
  reason: string;
  targetKind: PageTargetKind;
  targetRole?: string | null;
  targetUserId?: string | null;
  escalateAfterMin?: number;
}

const ESCALATION_QUEUE = 'pager-escalation';
const SERVICE_ROLES = ['HEAD', 'DOCTOR', 'RESIDENT', 'HEAD_NURSE', 'NURSE', 'SECRETARY'];

/**
 * Pager: page a role, a role of a service, or a person. Delivery = real-time socket event
 * (`pager:new`, the browser rings until answered) + an URGENT notification (in-app + phone push).
 * Not answered in time → escalation (pg-boss delayed job): level 1 = head of service / head
 * nurse (or the managers when no service), level 2 = owners + clinic admins. Everything logged.
 */
@Injectable()
export class PagerService implements OnModuleInit {
  private readonly logger = new Logger(PagerService.name);

  constructor(
    @InjectRepository(PageAlertEntity) private readonly repo: Repository<PageAlertEntity>,
    private readonly dataSource: DataSource,
    private readonly events: EventEmitter2,
    private readonly gateway: NotificationGateway,
    @InjectPgBoss() private readonly boss: PgBoss,
  ) {}

  async onModuleInit() {
    try {
      await this.boss.createQueue(ESCALATION_QUEUE);
      await this.boss.work(ESCALATION_QUEUE, async (jobs: any) => {
        for (const job of Array.isArray(jobs) ? jobs : [jobs]) {
          await this.escalate(job?.data?.pageId, Number(job?.data?.level ?? 1)).catch((e) =>
            this.logger.warn(`escalation failed: ${e.message}`),
          );
        }
      });
    } catch (e: any) {
      this.logger.warn(`pager worker not started: ${e.message}`);
    }
  }

  // ── Who works here ─────────────────────────────────────────────────────

  /** Owner, staff or doctor of the facility (pages stay inside a facility). */
  async assertMember(userId: string, clinicId: string) {
    const [row] = await this.dataSource.query(
      `SELECT 1 FROM facility_ownership WHERE user_id = $1 AND clinic_id = $2 AND is_active = true
       UNION ALL SELECT 1 FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE c.id = $2 AND co.user_id = $1
       UNION ALL SELECT 1 FROM clinic_staff WHERE user_id = $1 AND clinic_id = $2 AND status = 'ACTIVE'
       UNION ALL SELECT 1 FROM doctor d JOIN doctor_branch_associations dba ON dba.doctor_id = d.id AND dba."isActive" = true
                 JOIN clinic_branch cb ON cb.id = dba.branch_id WHERE d.user_id = $1 AND cb.clinic_id = $2
       LIMIT 1`,
      [userId, clinicId],
    );
    if (!row) throw new ForbiddenException('You do not work at this facility');
  }

  /** Doctors of the facility: linked to a branch (this one when given) or members of one of its services. */
  async doctorsOf(clinicId: string, branchId?: string | null): Promise<string[]> {
    const rows: Array<{ user_id: string }> = await this.dataSource.query(
      `SELECT d.user_id FROM doctor d
         JOIN doctor_branch_associations dba ON dba.doctor_id = d.id AND dba."isActive" = true
         JOIN clinic_branch cb ON cb.id = dba.branch_id
        WHERE cb.clinic_id = $1 AND ($2::uuid IS NULL OR cb.id = $2)
       UNION
       SELECT sm.user_id FROM service_member sm JOIN department dp ON dp.id = sm.service_id
        WHERE dp.clinic_id = $1 AND sm.is_active = true AND sm.role::text IN ('HEAD', 'DOCTOR', 'RESIDENT')`,
      [clinicId, branchId ?? null],
    ).catch(() => []);
    return [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
  }

  /** What can be paged here: the doctors count (staff roles come with their own counts). */
  async targets(userId: string, clinicId: string, branchId?: string | null) {
    await this.assertMember(userId, clinicId);
    const allDoctors = await this.doctorsOf(clinicId, branchId);
    // Service roles: people per service and role, without the sender ("only you" shown in the form)
    const rows: Array<{ service_id: string; role: string; user_id: string }> = await this.dataSource.query(
      `SELECT DISTINCT sm.service_id, sm.role::text AS role, sm.user_id FROM service_member sm
         JOIN department d ON d.id = sm.service_id
        WHERE d.clinic_id = $1 AND sm.is_active = true`,
      [clinicId],
    ).catch(() => []);
    const serviceRoles: Record<string, Record<string, { others: number; you: boolean }>> = {};
    const bump = (sid: string, role: string, uid: string) => {
      const s = (serviceRoles[sid] ??= {});
      const r = (s[role] ??= { others: 0, you: false });
      if (uid === userId) r.you = true;
      else r.others++;
    };
    for (const r of rows) {
      bump(r.service_id, r.role, r.user_id);
      // "DOCTOR" of a service also reaches its head and residents (see resolveRecipients)
      if (r.role === 'HEAD' || r.role === 'RESIDENT') bump(r.service_id, 'DOCTOR', r.user_id);
    }
    return {
      doctors: allDoctors.filter((id) => id !== userId).length,
      doctorsIncludesYou: allDoctors.includes(userId),
      serviceRoles,
    };
  }

  /** People reached by a target (active, of this facility; branch-attached staff of another branch excluded). */
  async resolveRecipients(input: Pick<CreatePageInput, 'clinicId' | 'branchId' | 'serviceId' | 'targetKind' | 'targetRole' | 'targetUserId'>): Promise<string[]> {
    let rows: Array<{ user_id: string }> = [];
    if (input.targetKind === 'PERSON') {
      if (!input.targetUserId) throw new BadRequestException('Choose the person to page');
      rows = [{ user_id: input.targetUserId }];
    } else if (input.targetKind === 'SERVICE_ROLE') {
      if (!input.serviceId || !SERVICE_ROLES.includes(String(input.targetRole))) {
        throw new BadRequestException('Choose the service and the role to page');
      }
      rows = await this.dataSource.query(
        `SELECT DISTINCT sm.user_id FROM service_member sm
           JOIN department d ON d.id = sm.service_id
          WHERE sm.service_id = $1 AND sm.is_active = true AND d.clinic_id = $2
            AND (sm.role::text = $3 OR ($3 = 'DOCTOR' AND sm.role::text IN ('HEAD', 'RESIDENT')))`,
        [input.serviceId, input.clinicId, input.targetRole],
      );
    } else if (input.targetRole === 'DOCTOR') {
      // "Doctors": every doctor of the facility (branch links + service members)
      return this.doctorsOf(input.clinicId, input.branchId ?? null);
    } else {
      if (!input.targetRole) throw new BadRequestException('Choose the role to page');
      rows = await this.dataSource.query(
        `SELECT DISTINCT cs.user_id FROM clinic_staff cs
          WHERE cs.clinic_id = $1 AND cs.status = 'ACTIVE'
            AND (cs.role::text = $2 OR cs.custom_role_id::text = $2
                 OR EXISTS (SELECT 1 FROM staff_assignment_role sar WHERE sar.staff_id = cs.id AND sar.role::text = $2))
            AND ($3::uuid IS NULL OR cs.branch_id IS NULL OR cs.branch_id = $3
                 OR EXISTS (SELECT 1 FROM staff_branch_associations sba WHERE sba.staff_id = cs.id AND sba.branch_id = $3))`,
        [input.clinicId, input.targetRole, input.branchId ?? null],
      ).catch(async () =>
        // staff_assignment_role may not exist on older databases
        this.dataSource.query(
          `SELECT DISTINCT cs.user_id FROM clinic_staff cs
            WHERE cs.clinic_id = $1 AND cs.status = 'ACTIVE' AND (cs.role::text = $2 OR cs.custom_role_id::text = $2)`,
          [input.clinicId, input.targetRole],
        ),
      );
    }
    return [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
  }

  // ── Create / answer ────────────────────────────────────────────────────

  async create(userId: string, input: CreatePageInput) {
    await this.assertMember(userId, input.clinicId);
    const reason = String(input.reason ?? '').trim();
    if (!reason) throw new BadRequestException('Say why you page');
    const matched = await this.resolveRecipients(input);
    const recipients = matched.filter((id) => id !== userId);
    if (!recipients.length) {
      // A page never goes back to its sender: say so when they are the only one in that role.
      if (matched.length) throw new BadRequestException({ code: 'PAGE_ONLY_YOU', message: 'You are the only person in this role' });
      throw new BadRequestException({ code: 'PAGE_NO_RECIPIENT', message: 'Nobody matches this role right now' });
    }
    const page = await this.repo.save(
      this.repo.create({
        clinicId: input.clinicId,
        branchId: input.branchId ?? null,
        serviceId: input.serviceId ?? null,
        patientId: input.patientId ?? null,
        bedId: input.bedId ?? null,
        admissionId: input.admissionId ?? null,
        location: input.location?.slice(0, 200) ?? null,
        priority: (['NORMAL', 'URGENT', 'EMERGENCY'] as const).includes(input.priority as any) ? input.priority! : 'URGENT',
        reason: reason.slice(0, 500),
        targetKind: input.targetKind,
        targetRole: input.targetRole ?? null,
        targetUserId: input.targetUserId ?? null,
        recipients,
        createdById: userId,
        escalateAfterMin: Math.min(Math.max(Number(input.escalateAfterMin) || 5, 1), 60),
      }),
    );
    await this.deliver(page, recipients);
    await this.scheduleEscalation(page, 1);
    return this.view(page);
  }

  private async scheduleEscalation(page: PageAlertEntity, level: number) {
    if (level > 2) return;
    await this.boss
      .send(ESCALATION_QUEUE, { pageId: page.id, level }, {
        startAfter: new Date(Date.now() + page.escalateAfterMin * 60_000),
        singletonKey: `pager:${page.id}:${level}`,
      })
      .catch((e) => this.logger.warn(`escalation not scheduled: ${e.message}`));
  }

  private async deliver(page: PageAlertEntity, to: string[]) {
    const view = await this.view(page);
    for (const uid of to) this.gateway.emitToUser(uid, 'pager:new', view);
    this.events.emit('notification.dispatch', {
      type: 'pager.page',
      category: notification_category.ORDER_CRITICAL_FINDING,
      priority: page.priority === 'NORMAL' ? notification_priority.HIGH : notification_priority.URGENT,
      recipientIds: to,
      title: `${page.priority === 'EMERGENCY' ? '🚨 ' : ''}${view.fromName ?? 'Shiffa'} : ${page.location ?? ''}`.trim(),
      message: page.reason,
      data: { pageId: page.id },
      channels: [NotificationChannel.IN_APP],
    });
  }

  /** "On my way": the first answer stops the alarm for everyone. */
  async ack(userId: string, id: string) {
    const page = await this.mine(userId, id);
    if (page.status === 'SENT' || page.status === 'ESCALATED') {
      page.status = 'ACKED';
      page.ackedById = userId;
      page.ackedAt = new Date();
      await this.repo.save(page);
      const view = await this.view(page);
      for (const uid of new Set([...page.recipients, page.createdById])) this.gateway.emitToUser(uid, 'pager:update', view);
    }
    return this.view(page);
  }

  /** "Can't come": the others keep ringing; if everyone declines, it escalates now. */
  async decline(userId: string, id: string) {
    const page = await this.mine(userId, id);
    if (!['SENT', 'ESCALATED'].includes(page.status)) return this.view(page);
    page.declinedBy = [...new Set([...(page.declinedBy ?? []), userId])];
    await this.repo.save(page);
    this.gateway.emitToUser(userId, 'pager:update', await this.view(page));
    if (page.recipients.every((r) => page.declinedBy.includes(r))) await this.escalate(page.id, page.escalationLevel + 1);
    return this.view(page);
  }

  async resolve(userId: string, id: string) {
    const page = await this.mine(userId, id);
    return this.close(page, 'RESOLVED');
  }

  async cancel(userId: string, id: string) {
    const page = await this.repo.findOne({ where: { id } });
    if (!page) throw new NotFoundException('Page not found');
    if (page.createdById !== userId) throw new ForbiddenException('Only the person who paged can cancel');
    return this.close(page, 'CANCELLED');
  }

  private async close(page: PageAlertEntity, status: 'RESOLVED' | 'CANCELLED') {
    if (page.status !== 'RESOLVED' && page.status !== 'CANCELLED') {
      page.status = status;
      page.resolvedAt = new Date();
      await this.repo.save(page);
      const view = await this.view(page);
      for (const uid of new Set([...page.recipients, page.createdById])) this.gateway.emitToUser(uid, 'pager:update', view);
    }
    return this.view(page);
  }

  /** Nobody answered: page the next level and say so to the sender. */
  async escalate(pageId: string, level: number) {
    const page = await this.repo.findOne({ where: { id: pageId } });
    if (!page || !['SENT', 'ESCALATED'].includes(page.status) || level <= page.escalationLevel) return;
    let extra: Array<{ user_id: string }> = [];
    if (level === 1 && page.serviceId) {
      extra = await this.dataSource.query(
        `SELECT user_id FROM service_member WHERE service_id = $1 AND is_active = true AND role::text IN ('HEAD', 'HEAD_NURSE')`,
        [page.serviceId],
      );
    }
    if (!extra.length) {
      extra = await this.dataSource.query(
        `SELECT user_id FROM facility_ownership WHERE clinic_id = $1 AND is_active = true
         UNION SELECT cs.user_id FROM clinic_staff cs WHERE cs.clinic_id = $1 AND cs.status = 'ACTIVE' AND cs.role::text = 'CLINIC_ADMIN'`,
        [page.clinicId],
      );
      level = 2;
    }
    const added = [...new Set(extra.map((e) => e.user_id))].filter((u) => u && !page.recipients.includes(u) && u !== page.createdById);
    page.escalationLevel = level;
    page.status = 'ESCALATED';
    page.recipients = [...page.recipients, ...added];
    await this.repo.save(page);
    if (added.length) await this.deliver(page, added);
    this.gateway.emitToUser(page.createdById, 'pager:update', await this.view(page));
    await this.scheduleEscalation(page, level + 1);
  }

  // ── Reading ────────────────────────────────────────────────────────────

  private async mine(userId: string, id: string) {
    const page = await this.repo.findOne({ where: { id } });
    if (!page) throw new NotFoundException('Page not found');
    if (!page.recipients.includes(userId) && page.createdById !== userId) throw new ForbiddenException('This page is not for you');
    return page;
  }

  /** Active pages for me (to answer) and the ones I sent (to follow). */
  async active(userId: string) {
    const rows = await this.repo
      .createQueryBuilder('p')
      .where(`p.status IN ('SENT', 'ESCALATED', 'ACKED')`)
      .andWhere(`(:uid = ANY(p.recipients) OR p.created_by_id = :uid)`, { uid: userId })
      .andWhere(`p.created_at > now() - interval '12 hours'`)
      .orderBy('p.created_at', 'DESC')
      .take(30)
      .getMany();
    return Promise.all(rows.map((r) => this.view(r, userId)));
  }

  /** Log of a facility's pages (managers / the bed board). */
  async log(userId: string, clinicId: string, days = 7) {
    await this.assertMember(userId, clinicId);
    const rows = await this.repo
      .createQueryBuilder('p')
      .where('p.clinic_id = :clinicId', { clinicId })
      .andWhere(`p.created_at > now() - make_interval(days => :days)`, { days: Math.min(Math.max(days, 1), 90) })
      .orderBy('p.created_at', 'DESC')
      .take(200)
      .getMany();
    return Promise.all(rows.map((r) => this.view(r, userId)));
  }

  private async view(p: PageAlertEntity, forUserId?: string) {
    const ids = [...new Set([p.createdById, p.ackedById].filter(Boolean) as string[])];
    const names: Array<{ id: string; name: string }> = ids.length
      ? await this.dataSource.query(
          `SELECT id, NULLIF(TRIM(CONCAT("firstName", ' ', "lastName")), '') AS name FROM "user" WHERE id = ANY($1::uuid[])`,
          [ids],
        )
      : [];
    const nameOf = (id?: string | null) => names.find((n) => n.id === id)?.name ?? null;
    return {
      id: p.id,
      clinicId: p.clinicId,
      serviceId: p.serviceId,
      patientId: p.patientId,
      bedId: p.bedId,
      location: p.location,
      priority: p.priority,
      reason: p.reason,
      targetKind: p.targetKind,
      targetRole: p.targetRole,
      status: p.status,
      escalationLevel: p.escalationLevel,
      recipientsCount: p.recipients.length,
      fromId: p.createdById,
      fromName: nameOf(p.createdById),
      ackedByName: nameOf(p.ackedById),
      ackedAt: p.ackedAt,
      createdAt: p.createdAt,
      resolvedAt: p.resolvedAt,
      mine: forUserId ? p.createdById === forUserId : undefined,
      declinedByMe: forUserId ? (p.declinedBy ?? []).includes(forUserId) : undefined,
    };
  }

  /** People of this facility to page by name (search). */
  async people(userId: string, clinicId: string, q: string) {
    await this.assertMember(userId, clinicId);
    const like = `%${String(q ?? '').trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    return this.dataSource.query(
      `SELECT * FROM (
         SELECT DISTINCT u.id, NULLIF(TRIM(CONCAT(u."firstName", ' ', u."lastName")), '') AS name, cs.role::text AS role
           FROM clinic_staff cs JOIN "user" u ON u.id = cs.user_id
          WHERE cs.clinic_id = $1 AND cs.status = 'ACTIVE'
         UNION
         SELECT DISTINCT u.id, NULLIF(TRIM(CONCAT(u."firstName", ' ', u."lastName")), ''), 'DOCTOR'
           FROM doctor d JOIN "user" u ON u.id = d.user_id
           JOIN doctor_branch_associations dba ON dba.doctor_id = d.id AND dba."isActive" = true
           JOIN clinic_branch cb ON cb.id = dba.branch_id
          WHERE cb.clinic_id = $1
         UNION
         SELECT DISTINCT u.id, NULLIF(TRIM(CONCAT(u."firstName", ' ', u."lastName")), ''), sm.role::text
           FROM service_member sm JOIN department dp ON dp.id = sm.service_id JOIN "user" u ON u.id = sm.user_id
          WHERE dp.clinic_id = $1 AND sm.is_active = true
         UNION
         SELECT DISTINCT u.id, NULLIF(TRIM(CONCAT(u."firstName", ' ', u."lastName")), ''), 'OWNER'
           FROM facility_ownership fo JOIN "user" u ON u.id = fo.user_id
          WHERE fo.clinic_id = $1 AND fo.is_active = true
       ) x WHERE x.id <> $3 AND ($2 = '%%' OR x.name ILIKE $2) ORDER BY x.name LIMIT 60`,
      [clinicId, like, userId],
    ).then((rows: Array<{ id: string; name: string | null; role: string }>) => {
      // one line per person (a doctor can also be a service member)
      const seen = new Set<string>();
      return rows.filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true))).slice(0, 30);
    });
  }
}

