import { AvailabilityService } from 'src/working_hours/availability.service';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, LessThan } from 'typeorm';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { algeriaNow } from 'src/clinic_branch/scheduling-mode';
import { DepartmentEntity } from 'src/hospital/entity/department.entity';
import { queue_session_status, queue_ticket_status } from 'src/common/enum/all.enum';
import { phaseOf } from 'src/working_hours/working-hours.service';
import { QueueSessionEntity } from './entity/queue_session.entity';
import { QueueTicketEntity } from './entity/queue_ticket.entity';
import { ClinicQueueService } from './clinic_queue.service';
import { QueueHoursService } from './queue-hours.service';
import { QueueRepository } from './clinic_queue.repository';
import { JoinQueueDto, OnlineJoinQueueDto } from './dto/join-queue.dto';

/**
 * Hospital ticket queues: one queue per SERVICE and day (owner_type
 * 'SERVICE'). Hospitals have no appointments — a patient takes a ticket for
 * "Cardiologie" and any on-duty doctor of the service calls the next one.
 *
 * Tickets, calling, start / complete / no-show reuse the normal queue engine
 * (ClinicQueueService); only the session choice and hours are service-aware.
 * Hours: the service's own hours when set, else its branch's hours.
 */
@Injectable()
export class ServiceQueueService {
  private readonly logger = new Logger(ServiceQueueService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly queue: ClinicQueueService,
    private readonly queueRepo: QueueRepository,
    private readonly hours: QueueHoursService,
    private readonly availability: AvailabilityService,
  ) {}

  // ─── Service + hours ─────────────────────────────────────

  /**
   * What a ticket is for: a hospital SERVICE (department row) or a hospital's
   * internal LABORATORY / RADIOLOGY (child clinic, "technical service" -
   * tickets go to its own daily queue, worked by its own staff).
   */
  private async load(id: string): Promise<QueueTarget> {
    const branches = this.dataSource.getRepository(ClinicBranchEntity);
    const service = await this.dataSource.getRepository(DepartmentEntity).findOne({ where: { id } });
    if (service) {
      if (!service.isActive) throw new NotFoundException('Service not found');
      const branch =
        (service.branchId && (await branches.findOne({ where: { id: service.branchId } }))) ||
        (await branches.findOne({ where: { clinicId: service.clinicId, isMainBranch: true } })) ||
        (await branches.findOne({ where: { clinicId: service.clinicId }, order: { createdAt: 'ASC' } as any }));
      if (!branch) throw new NotFoundException('Hospital branch not found');
      return { kind: 'SERVICE', id, name: service.name, service, branch, hoursBranch: withServiceHours(branch, service) };
    }
    const [tech] = await this.dataSource.query(
      `SELECT c.id, c.name FROM clinic c JOIN clinic p ON p.id = c.parent_clinic_id
        WHERE c.id = $1 AND c.facility_type IN ('LABORATORY', 'RADIOLOGY') AND c."isActive"
          AND p.facility_type = 'HOSPITAL'`,
      [id],
    );
    if (!tech) throw new NotFoundException('Service not found');
    const branch =
      (await branches.findOne({ where: { clinicId: tech.id, isMainBranch: true } })) ||
      (await branches.findOne({ where: { clinicId: tech.id } }));
    if (!branch) throw new NotFoundException('Branch not found');
    return { kind: 'TECHNICAL', id, name: tech.name, service: null, branch, hoursBranch: branch };
  }

  // ─── Sessions ────────────────────────────────────────────

  private findSession(t: QueueTarget, date: string) {
    const where =
      t.kind === 'SERVICE'
        ? { serviceId: t.id, date, ownerType: 'SERVICE' }
        : { clinicId: t.id, date, ownerType: 'DEPARTMENT' };
    return this.dataSource.getRepository(QueueSessionEntity).findOne({ where: where as any });
  }

  /** The queue of a day, created on demand (one per service / internal facility and day). */
  private async sessionOf(t: QueueTarget, date: string, openedBy?: string): Promise<QueueSessionEntity> {
    let session = await this.findSession(t, date);
    if (session) return session;
    if (t.kind === 'TECHNICAL') {
      // the facility's own day queue (the one its staff screens already use)
      return this.queueRepo.findOrCreateDepartmentSession(t.id, t.branch.id, date, openedBy);
    }

    await this.closeEarlierDays(t.id, date);
    const repo = this.dataSource.getRepository(QueueSessionEntity);
    const now = algeriaNow();
    const windows = await this.hours.windowsFor(t.hoursBranch, null, weekdayOf(date));
    const open = date === now.date && phaseOf(windows, now.hhmm) === 'in';
    try {
      session = await repo.save(
        repo.create({
          ownerType: 'SERVICE',
          serviceId: t.id,
          doctorId: null,
          branchId: t.branch.id,
          clinicId: t.service!.clinicId,
          date,
          status: open ? queue_session_status.OPEN : queue_session_status.PAUSED,
          openedAt: open ? new Date() : null,
          openedBy: open ? openedBy ?? null : null,
        } as any) as any,
      );
    } catch (e) {
      session = await this.findSession(t, date); // created by a concurrent request
      if (!session) throw e;
    }
    return session!;
  }

  /** Yesterday's queue still open: close it (waiting patients are notified). */
  private async closeEarlierDays(serviceId: string, date: string) {
    const stale = await this.dataSource.getRepository(QueueSessionEntity).find({
      where: { serviceId, ownerType: 'SERVICE', date: LessThan(date) } as any,
    });
    for (const s of stale) {
      if (s.status === queue_session_status.CLOSED) continue;
      try {
        await this.queue.closeQueue(s.id);
      } catch (e: any) {
        this.logger.warn(`Could not close old service queue ${s.id}: ${e.message}`);
      }
    }
  }

  /** Session a new ticket goes to: today while it still opens today, else its next open day. */
  private async sessionForNewTicket(id: string, openedBy?: string) {
    const t = await this.load(id);
    const svc = t.kind === 'SERVICE' ? t.id : null;
    let day = await this.hours.ticketDay(t.hoursBranch, null, new Date(), false, svc);
    let session = await this.sessionOf(t, day.date, openedBy);
    if (session.status === queue_session_status.CLOSED) {
      day = await this.hours.ticketDay(t.hoursBranch, null, new Date(), true, svc);
      session = await this.sessionOf(t, day.date, openedBy);
    }
    return { target: t, session, day };
  }

  /**
   * Today's queue, opened automatically during opening hours. A queue that
   * staff paused by hand (openedAt already set) stays paused.
   */
  private async todaySession(id: string, userId?: string) {
    const t = await this.load(id);
    const now = algeriaNow();
    let session = await this.sessionOf(t, now.date, userId);
    const windows = await this.hours.windowsFor(t.hoursBranch, null, now.weekday);
    if (session.status === queue_session_status.PAUSED && !session.openedAt && phaseOf(windows, now.hhmm) === 'in') {
      session = await this.queueRepo.updateSession(session.id, {
        status: queue_session_status.OPEN,
        openedAt: new Date(),
      } as any);
    }
    return { target: t, session, windows };
  }

  // ─── Patients / reception ────────────────────────────────

  /** What a patient sees before taking a ticket (never creates anything). */
  async preview(serviceId: string) {
    const q = await this.load(serviceId);
    const svc = q.kind === 'SERVICE' ? q.id : null;
    let target = await this.hours.ticketDay(q.hoursBranch, null, new Date(), false, svc);
    let session = await this.findSession(q, target.date);
    if (session?.status === queue_session_status.CLOSED) {
      target = await this.hours.ticketDay(q.hoursBranch, null, new Date(), true, svc);
      session = await this.findSession(q, target.date);
    }
    const t = algeriaNow();
    const isToday = target.date === t.date;
    const waiting = session ? (await this.queueRepo.getWaitingTickets(session.id)).length : 0;
    let nowServing: string | null = null;
    if (session) {
      const serving = await this.queueRepo.getActiveTickets(session.id, [
        queue_ticket_status.IN_PROGRESS,
        queue_ticket_status.CALLED,
      ]);
      nowServing = serving.sort((a, b) => (b.ticketNumber ?? 0) - (a.ticketNumber ?? 0))[0]?.ticketDisplay ?? null;
    }
    const windows = target.windows;
    const nextOpening = isToday ? windows.find((w) => w.end > t.hhmm) : windows[0];
    return {
      serviceId,
      serviceName: q.name,
      kind: q.kind,
      date: target.date,
      isToday,
      state: target.phase === 'in' && isToday ? 'open' : target.phase === 'gap' && isToday ? 'on_break' : 'not_open_yet',
      windows,
      opensAt: nextOpening?.start ?? null,
      closesAt: windows.length ? windows[windows.length - 1].end : null,
      waitingCount: waiting,
      nowServing,
      position: waiting + 1,
      estimatedWaitMinutes: Math.round((session?.avgServiceTimeMinutes || 15) * waiting),
    };
  }

  /** Reception adds a walk-in patient to the service queue. */
  async joinWalkIn(serviceId: string, dto: JoinQueueDto, staffUserId: string): Promise<QueueTicketEntity> {
    // The patient is at the desk now: today's queue (the one the board shows), also outside
    // the hours — never the next opening day like an online ticket.
    const { session } = await this.todaySession(serviceId, staffUserId);
    if (session.status === queue_session_status.CLOSED) {
      throw new BadRequestException({ code: 'QUEUE_CLOSED', message: 'The queue of this service is closed today' });
    }
    return this.queue.joinQueue({ ...dto, queueSessionId: session.id, doctorId: undefined, branchId: undefined });
  }

  /** A patient takes a ticket online for themself. */
  async joinOnline(serviceId: string, dto: OnlineJoinQueueDto, userId: string): Promise<QueueTicketEntity> {
    const { session } = await this.sessionForNewTicket(serviceId);
    return this.queue.joinOnline(
      Object.assign(new OnlineJoinQueueDto(), dto, {
        queueSessionId: session.id,
        doctorId: undefined,
        branchId: undefined,
      }),
      userId,
    );
  }

  // ─── Staff / doctors ─────────────────────────────────────

  /** Today's queue of the service with its tickets. */
  async today(serviceId: string, userId?: string) {
    const { target, session, windows } = await this.todaySession(serviceId, userId);
    const full = await this.queueRepo.getSessionWithTickets(session.id);
    return { ...full, windows, kind: target.kind, name: target.name };
  }

  /**
   * Call the next patient. A doctor must belong to the service; the claim is
   * atomic (SKIP LOCKED) so two doctors never get the same patient, and
   * tickets reception gave to me come first. A nurse / receptionist calls
   * the next unassigned patient without giving him to a doctor.
   */
  async callNext(serviceId: string, userId: string): Promise<QueueTicketEntity | null> {
    const { target, session } = await this.todaySession(serviceId, userId);
    if (session.status !== queue_session_status.OPEN) {
      throw new BadRequestException({ code: 'QUEUE_CLOSED', message: 'Queue session is not open' });
    }
    if (target.kind === 'TECHNICAL') {
      // lab / radiology staff take the next patient in order
      const [next] = await this.dataSource.query(
        `SELECT id FROM queue_ticket WHERE queue_session_id = $1 AND status = 'WAITING' AND "hasArrived" = true
          ORDER BY "priorityScore" ASC, "joinedAt" ASC LIMIT 1`,
        [session.id],
      );
      return next?.id ? this.queue.callNext(session.id, userId, next.id) : null;
    }
    const [member] = await this.dataSource.query(
      `SELECT doctor_id AS "doctorId" FROM service_member
        WHERE service_id = $1 AND user_id = $2 AND is_active = true LIMIT 1`,
      [serviceId, userId],
    );
    const [doctor] = await this.dataSource.query(`SELECT id FROM doctor WHERE user_id = $1 LIMIT 1`, [userId]);
    if (member?.doctorId) {
      const leave = await this.availability.closure({ serviceId, doctorId: member.doctorId });
      if (leave.closed && leave.reason === 'DOCTOR_ON_LEAVE') {
        throw new ForbiddenException({ code: 'DOCTOR_ON_LEAVE', until: leave.until ?? null, message: 'You are on leave' });
      }
    }
    if (doctor && !member?.doctorId) {
      throw new ForbiddenException({
        code: 'SERVICE_MEMBER_ONLY',
        message: 'Only doctors of this service can call its patients',
      });
    }

    let claimedId: string | null = null;
    if (member?.doctorId) {
      const rows: any = await this.dataSource.query(
        `UPDATE queue_ticket SET assigned_doctor_id = $2
          WHERE id = (
            SELECT id FROM queue_ticket
             WHERE queue_session_id = $1 AND status = 'WAITING' AND "hasArrived" = true
               AND (assigned_doctor_id IS NULL OR assigned_doctor_id = $2)
             ORDER BY (assigned_doctor_id = $2) DESC NULLS LAST, "priorityScore" ASC, "joinedAt" ASC
             FOR UPDATE SKIP LOCKED
             LIMIT 1)
          RETURNING id`,
        [session.id, member.doctorId],
      );
      claimedId = Array.isArray(rows?.[0]) ? rows[0][0]?.id ?? null : rows?.[0]?.id ?? null;
    } else {
      const [next] = await this.dataSource.query(
        `SELECT id FROM queue_ticket
          WHERE queue_session_id = $1 AND status = 'WAITING' AND "hasArrived" = true AND assigned_doctor_id IS NULL
          ORDER BY "priorityScore" ASC, "joinedAt" ASC LIMIT 1`,
        [session.id],
      );
      claimedId = next?.id ?? null;
    }
    if (!claimedId) return null;
    return this.queue.callNext(session.id, userId, claimedId);
  }

  /** Clinical services of a hospital that take tickets, with their hours (public page / reception). */
  async listForHospital(clinicId: string) {
    const services = await this.dataSource.getRepository(DepartmentEntity).find({
      where: { clinicId, isActive: true },
      order: { name: 'ASC' },
    });
    const technical: any[] = await this.dataSource.query(
      `SELECT c.id, c.name, c.facility_type AS type FROM clinic c JOIN clinic p ON p.id = c.parent_clinic_id
        WHERE c.parent_clinic_id = $1 AND c.facility_type IN ('LABORATORY', 'RADIOLOGY') AND c."isActive"
          AND p.facility_type = 'HOSPITAL'
        ORDER BY c.facility_type, c.name`,
      [clinicId],
    );
    const closed = await this.availability.closedFacilities(technical.map((t) => t.id));
    return [
      ...services.map((s) => ({
        id: s.id,
        kind: 'SERVICE' as const,
        name: s.name,
        type: s.type,
        specialty: s.specialty,
        branchId: s.branchId,
        openDays: s.openDays,
        openingTime: s.openingTime,
        closingTime: s.closingTime,
      })),
      ...technical.map((t) => ({
        id: t.id,
        kind: 'TECHNICAL' as const,
        name: t.name,
        type: t.type,
        specialty: null,
        closedUntil: closed.get(t.id) ?? null,
      })),
    ];
  }
}

type QueueTarget = {
  kind: 'SERVICE' | 'TECHNICAL';
  id: string;
  name: string;
  service: DepartmentEntity | null;
  branch: ClinicBranchEntity;
  hoursBranch: ClinicBranchEntity;
};

/** The branch as seen by a service queue: the service's own hours win when set. */
export function withServiceHours(
  branch: ClinicBranchEntity,
  service: Pick<DepartmentEntity, 'openDays' | 'openingTime' | 'closingTime'>,
): ClinicBranchEntity {
  return {
    ...branch,
    openDays: service.openDays?.length ? service.openDays : branch.openDays,
    openingTime: service.openingTime || branch.openingTime,
    closingTime: service.closingTime || branch.closingTime,
  } as ClinicBranchEntity;
}

/** Weekday (0 = Sunday) of a "YYYY-MM-DD" date. */
function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
