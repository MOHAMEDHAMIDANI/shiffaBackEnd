import { allowsQueue, resolveBookingMode } from 'src/clinic_branch/booking-mode';
import { AvailabilityService } from 'src/working_hours/availability.service';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
  ConflictException,
} from '@nestjs/common';
import { QueueRepository } from './clinic_queue.repository';
import { CreateQueueSessionDto } from './dto/create-queue-session.dto';
import { JoinQueueDto, OnlineJoinQueueDto } from './dto/join-queue.dto';
import { TransferTicketDto, HoldTicketDto } from './dto/update-ticket.dto';
import { QueueFilterDto } from './dto/queue-filter.dto';
import { QueueSessionEntity } from './entity/queue_session.entity';
import { QueueTicketEntity } from './entity/queue_ticket.entity';
import {
  NotificationChannel,
  queue_entry_type,
  queue_hold_behavior,
  queue_session_status,
  queue_ticket_status,
} from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';

import { EventPublisher } from 'src/events/event.publisher';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { forwardRef, Inject } from '@nestjs/common';
import { In, Repository } from 'typeorm';
import { staleLayoutCondition, UNSERVED_TICKET } from './queue-mode-switch';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { SmsService } from './sms.service';
import { VisitService } from 'src/visit/visit.service';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { PatientResolverService } from 'src/patient/patient-resolver.service';
import { algeriaNow, isSharedBranch } from 'src/clinic_branch/scheduling-mode';
import { QueueHoursService, phaseOf, QueueWindow } from './queue-hours.service';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';

@Injectable()
export class ClinicQueueService {
  private readonly logger = new Logger(ClinicQueueService.name);

  constructor(
    private readonly queueRepo: QueueRepository,
    private readonly eventPublisher: EventPublisher,
    private readonly eventEmitter: EventEmitter2,
    private readonly smsService: SmsService,
    @InjectRepository(ClinicBranchEntity)
    private readonly branchRepo: Repository<ClinicBranchEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    @InjectRepository(PatientEntity)
    private readonly patientRepo: Repository<PatientEntity>,
    private readonly visitService: VisitService,
    private readonly patientResolver: PatientResolverService,
    private readonly dataSource: DataSource,
    private readonly hours: QueueHoursService,
    private readonly availability: AvailabilityService,
  ) {}

  /** Last time the hours sync ran — transitions happen when a boundary is crossed since then. */
  private lastHoursSync: Date | null = null;
  /** Opening windows per queue and day (settings may change: kept 5 minutes). */
  private windowsCache = new Map<string, { at: number; windows: QueueWindow[] }>();

  private async windowsToday(branch: ClinicBranchEntity, doctorId: string | null, weekday: number, date: string) {
    const key = `${branch.id}|${doctorId ?? 'shared'}|${date}`;
    const hit = this.windowsCache.get(key);
    if (hit && Date.now() - hit.at < 5 * 60_000) return hit.windows;
    const windows = await this.hours.windowsFor(branch, doctorId, weekday);
    this.windowsCache.set(key, { at: Date.now(), windows });
    if (this.windowsCache.size > 5000) this.windowsCache.clear();
    return windows;
  }

  /**
   * Status a NEW session of `date` starts with: OPEN only if it is today and
   * the queue is inside its opening hours right now; otherwise PAUSED and not
   * opened yet — patients can already take tickets, nobody can be called
   * before opening time.
   */
  private async initialStatusFor(branch: ClinicBranchEntity, doctorId: string | null, date: string) {
    const t = algeriaNow();
    if (date !== t.date) return queue_session_status.PAUSED;
    const windows = await this.windowsToday(branch, doctorId, t.weekday, t.date);
    return phaseOf(windows, t.hhmm) === 'in' ? queue_session_status.OPEN : queue_session_status.PAUSED;
  }

  private today(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  /** Doctor entity id of a user (null when the user is not a doctor). */
  private async doctorIdOfUser(userId?: string | null): Promise<string | null> {
    if (!userId) return null;
    const d = await this.dataSource.getRepository(DoctorEntity).findOne({ where: { userId } as any, select: ['id'] });
    return d?.id ?? null;
  }

  // ==================== Shared (branch) queue ====================

  /**
   * The shared session of a branch for a day (today by default), created on
   * demand. Its status follows the branch opening hours (see initialStatusFor
   * and syncQueuesWithHours).
   */
  async getOrOpenBranchSession(branchId: string, openedBy?: string, date?: string): Promise<QueueSessionEntity> {
    const branch = await this.branchRepo.findOne({ where: { id: branchId } });
    if (!branch) throw new NotFoundException('Branch not found');
    if (!isSharedBranch(branch)) {
      throw new BadRequestException({ code: 'QUEUE_PER_DOCTOR_BRANCH', message: 'This branch uses one queue per doctor' });
    }
    const day = date || algeriaNow().date;
    const initial = await this.initialStatusFor(branch, null, day);
    const session = await this.queueRepo.findOrCreateBranchSession(branch.clinicId, branchId, day, openedBy, initial);
    return this.queueRepo.getSession(session.id);
  }

  /**
   * Session a NEW ticket goes to when the caller did not pick one: today's
   * while the queue still opens (or is open) today; otherwise the next day it
   * opens — patients can take a ticket at night for the next opening.
   */
  private async sessionForNewTicket(branch: ClinicBranchEntity, doctorId: string | null): Promise<QueueSessionEntity> {
    const create = async (date: string) => {
      const initial = await this.initialStatusFor(branch, doctorId, date);
      return doctorId
        ? this.queueRepo.findOrCreateSession(doctorId, branch.id, branch.clinicId, date, undefined, initial)
        : this.queueRepo.findOrCreateBranchSession(branch.clinicId, branch.id, date, undefined, initial);
    };
    let target = await this.hours.ticketDay(branch, doctorId);
    let session = await create(target.date);
    if (session.status === queue_session_status.CLOSED) {
      // today's queue is already closed (end of day / closed by staff): next opening
      target = await this.hours.ticketDay(branch, doctorId, new Date(), true);
      session = await create(target.date);
    }
    return session;
  }

  /**
   * Every minute (scheduler). Opens / pauses / closes queues with their hours
   * — only when a boundary is crossed, so a manual pause or close by staff in
   * the middle of a period is never undone:
   *  - opening time → OPEN (creates today's session if needed);
   *  - between two periods (break, morning/afternoon) → PAUSED;
   *  - closing time → CLOSED (waiting patients are notified).
   * Shared queues follow the branch; doctors' queues follow their gear
   * settings, else their working hours, else the branch.
   */
  async syncQueuesWithHours(now: Date = new Date()): Promise<{ opened: number; paused: number; closed: number }> {
    const t = algeriaNow(now);
    const prev = algeriaNow(this.lastHoursSync ?? new Date(now.getTime() - 60_000));
    this.lastHoursSync = now;
    const stats = { opened: 0, paused: 0, closed: 0 };

    const branches = await this.branchRepo.find();
    const byId = new Map(branches.map((b) => [b.id, b]));
    const owners: Array<{ branch: ClinicBranchEntity; doctorId: string | null }> = [];
    for (const b of branches) if (isSharedBranch(b)) owners.push({ branch: b, doctorId: null });
    // doctors of per-doctor branches (active links) + doctor sessions already there today
    const pairs: Array<{ doctor_id: string; branch_id: string }> = await this.dataSource.query(
      `SELECT DISTINCT doctor_id, branch_id FROM doctor_branch_associations WHERE "isActive" = true
       UNION SELECT DISTINCT doctor_id, branch_id FROM queue_session WHERE date = $1 AND doctor_id IS NOT NULL`,
      [t.date],
    );
    for (const pr of pairs) {
      const b = byId.get(pr.branch_id);
      if (b && !isSharedBranch(b)) owners.push({ branch: b, doctorId: pr.doctor_id });
    }

    for (const { branch, doctorId } of owners) {
      try {
        const closedToday = await this.availability.closure(
          { clinicId: branch.clinicId, branchId: branch.id, doctorId },
          t.date,
        );
        if (closedToday.closed) {
          const open = doctorId
            ? await this.queueRepo.findSessionByDoctorBranchDate(doctorId, branch.id, t.date)
            : await this.queueRepo.findSharedSessionOfDay(branch.id, t.date);
          if (open && (open.status === queue_session_status.OPEN || open.status === queue_session_status.PAUSED)) {
            await this.closeQueue(open.id);
            stats.closed++;
          }
          continue;
        }
        const windows = await this.windowsToday(branch, doctorId, t.weekday, t.date);
        const phaseNow = phaseOf(windows, t.hhmm);
        const phasePrev = prev.date === t.date ? phaseOf(windows, prev.hhmm) : windows.length ? 'before' : 'off';
        if (phaseNow === phasePrev) continue;

        const session = doctorId
          ? await this.queueRepo.findSessionByDoctorBranchDate(doctorId, branch.id, t.date)
          : await this.queueRepo.findSharedSessionOfDay(branch.id, t.date);

        if (phaseNow === 'in') {
          if (!session) {
            const s = doctorId
              ? await this.queueRepo.findOrCreateSession(doctorId, branch.id, branch.clinicId, t.date, undefined, queue_session_status.OPEN)
              : await this.queueRepo.findOrCreateBranchSession(branch.clinicId, branch.id, t.date, undefined, queue_session_status.OPEN);
            await this.eventPublisher.publishQueue('queue:sessionOpened', { sessionId: s.id, branchId: branch.id, doctorId, reason: 'opening_hours' });
            stats.opened++;
          } else if (session.status === queue_session_status.PAUSED) {
            await this.queueRepo.updateSession(session.id, {
              status: queue_session_status.OPEN,
              ...(session.openedAt ? {} : { openedAt: now }),
            } as any);
            await this.eventPublisher.publishQueue('queue:sessionResumed', { sessionId: session.id, branchId: branch.id, reason: 'opening_hours' });
            stats.opened++;
          }
        } else if (phaseNow === 'gap') {
          if (session?.status === queue_session_status.OPEN) {
            await this.pauseQueue(session.id);
            stats.paused++;
          }
        } else if (phaseNow === 'after' || phaseNow === 'off') {
          if (session && (session.status === queue_session_status.OPEN || session.status === queue_session_status.PAUSED)) {
            await this.closeQueue(session.id);
            stats.closed++;
          }
        }
      } catch (e: any) {
        this.logger.warn(`Queue hours sync failed (branch ${branch.id}, doctor ${doctorId ?? 'shared'}): ${e.message}`);
      }
    }
    return stats;
  }

  /**
   * What a patient sees before taking a ticket: which queue (day, hours) the
   * ticket would go to and its live numbers. Never creates anything.
   * In a SHARED branch the ticket always goes to the facility queue.
   */
  async previewTicket(branchId: string, doctorId?: string | null) {
    const branch = await this.branchRepo.findOne({ where: { id: branchId } });
    if (!branch) throw new NotFoundException('Branch not found');
    const owner = isSharedBranch(branch) ? null : doctorId || null;
    if (!owner && !isSharedBranch(branch)) {
      throw new BadRequestException({ code: 'QUEUE_CHOOSE_DOCTOR', message: 'Choose a doctor: this branch has one queue per doctor' });
    }
    const find = (date: string) =>
      owner
        ? this.queueRepo.findSessionByDoctorBranchDate(owner, branch.id, date)
        : this.queueRepo.findSharedSessionOfDay(branch.id, date);

    let target = await this.hours.ticketDay(branch, owner);
    let session = await find(target.date);
    if (session?.status === queue_session_status.CLOSED) {
      target = await this.hours.ticketDay(branch, owner, new Date(), true);
      session = await find(target.date);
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
    const position = waiting + 1;
    const estimatedWaitMinutes = this.calculateEstimatedWait(session?.avgServiceTimeMinutes ?? 0, position);

    // Expected time: from now when the queue is running, else from its next opening
    const windows = target.windows;
    const nextOpening = isToday ? windows.find((w) => w.end > t.hhmm) : windows[0];
    const startHhmm =
      isToday && target.phase === 'in' ? t.hhmm : nextOpening ? (nextOpening.start > t.hhmm || !isToday ? nextOpening.start : t.hhmm) : null;
    let expectedAt: string | null = null;
    if (startHhmm) {
      const [h, m] = startHhmm.split(':').map(Number);
      const total = h * 60 + m + estimatedWaitMinutes;
      expectedAt = `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
    }

    const closedToday = isToday
      ? null
      : await this.availability.closure({ clinicId: branch.clinicId, branchId: branch.id, doctorId: owner }, t.date);
    return {
      date: target.date,
      isToday,
      /** why today is skipped (vacation, holiday, leave), when it is */
      closedToday: closedToday?.closed
        ? { reason: closedToday.reason, until: closedToday.until ?? null, kind: closedToday.kind ?? null }
        : null,
      /** open | not_open_yet | on_break */
      state: target.phase === 'in' && isToday ? 'open' : target.phase === 'gap' && isToday ? 'on_break' : 'not_open_yet',
      windows,
      opensAt: nextOpening?.start ?? null,
      closesAt: windows.length ? windows[windows.length - 1].end : null,
      waitingCount: waiting,
      nowServing,
      position,
      estimatedWaitMinutes,
      expectedAt,
      shared: !owner,
      doctorId: owner,
    };
  }

  /** Branch queue of today with its tickets (staff + doctors of the branch). */
  /**
   * Tickets already taken for a LATER day (online tickets go to the next opening day when the
   * queue does not open again today). The staff queue page shows only today: this tells it
   * "N tickets for Monday" so the reception sees them. Shared queue: the branch sessions;
   * per-doctor: that doctor's sessions.
   */
  async upcomingSessions(branchId: string, doctorId?: string | null) {
    const today = algeriaNow().date;
    const rows: Array<{ id: string; date: string; status: string; waiting: number; total: number }> = await this.dataSource.query(
      `SELECT s.id, to_char(s.date, 'YYYY-MM-DD') AS date, s.status::text AS status,
              count(t.id) FILTER (WHERE t.status::text IN ('WAITING', 'CALLED', 'ON_HOLD'))::int AS waiting,
              count(t.id) FILTER (WHERE t.status::text NOT IN ('CANCELLED'))::int AS total
         FROM queue_session s
         LEFT JOIN queue_ticket t ON t.queue_session_id = s.id
        WHERE s.branch_id = $1 AND s.date > $2::date AND s.status::text <> 'CLOSED'
          AND (($3::uuid IS NULL AND s.doctor_id IS NULL AND s.service_id IS NULL) OR s.doctor_id = $3::uuid)
        GROUP BY s.id
       HAVING count(t.id) FILTER (WHERE t.status::text NOT IN ('CANCELLED')) > 0
        ORDER BY s.date ASC
        LIMIT 7`,
      [branchId, today, doctorId || null],
    );
    return rows;
  }

  async getBranchQueueToday(branchId: string, openedBy?: string) {
    const session = await this.getOrOpenBranchSession(branchId, openedBy);
    return this.queueRepo.getSessionWithTickets(session.id);
  }

  /**
   * A doctor takes the next patient of the shared queue. The claim is atomic
   * (row lock, SKIP LOCKED): two doctors pressing "call next" together never
   * get the same patient. Tickets reception assigned to another doctor are
   * skipped; tickets assigned to me come first.
   */
  async callNextShared(branchId: string, callerUserId: string, doctorId?: string | null, anyDoctor = false): Promise<QueueTicketEntity | null> {
    // anyDoctor: reception calls the next patient without giving him to anyone
    // (even when the caller is also a doctor).
    const myDoctorId = doctorId || (anyDoctor ? null : await this.doctorIdOfUser(callerUserId));
    if (myDoctorId) {
      const leave = await this.availability.closure({ branchId, doctorId: myDoctorId });
      if (leave.closed && leave.reason === 'DOCTOR_ON_LEAVE') {
        throw new ForbiddenException({ code: 'DOCTOR_ON_LEAVE', until: leave.until ?? null, message: 'You are on leave' });
      }
    }
    const session = await this.getOrOpenBranchSession(branchId, callerUserId);
    if (session.status !== queue_session_status.OPEN) {
      throw new BadRequestException({ code: 'QUEUE_NOT_OPEN', message: 'Queue session is not open' });
    }
    // Reception (not a doctor): call the next unassigned patient; the doctor
    // who starts the consultation takes him.
    if (!myDoctorId) {
      const next: { id: string }[] = await this.dataSource.query(
        `SELECT id FROM queue_ticket
         WHERE queue_session_id = $1 AND status = 'WAITING' AND "hasArrived" = true AND assigned_doctor_id IS NULL
         ORDER BY "priorityScore" ASC, "joinedAt" ASC
         LIMIT 1`,
        [session.id],
      );
      if (!next[0]?.id) return null;
      return this.callNext(session.id, callerUserId, next[0].id);
    }
    const rows: { id: string }[] = await this.dataSource.query(
      `UPDATE queue_ticket SET assigned_doctor_id = $2
       WHERE id = (
         SELECT id FROM queue_ticket
         WHERE queue_session_id = $1 AND status = 'WAITING' AND "hasArrived" = true
           AND (assigned_doctor_id IS NULL OR assigned_doctor_id = $2)
         ORDER BY (assigned_doctor_id = $2) DESC NULLS LAST, "priorityScore" ASC, "joinedAt" ASC
         FOR UPDATE SKIP LOCKED
         LIMIT 1
       )
       RETURNING id`,
      [session.id, myDoctorId],
    );
    const claimedId = Array.isArray(rows?.[0]) ? (rows as any)[0][0]?.id : rows?.[0]?.id;
    if (!claimedId) return null;
    return this.callNext(session.id, callerUserId, claimedId);
  }

  /** Reception: give a waiting ticket of the shared queue to a doctor (or release it with null). */
  async assignTicket(ticketId: string, doctorId: string | null): Promise<QueueTicketEntity> {
    const ticket = await this.getTicketOrFail(ticketId);
    // Once a doctor called or is seeing the patient, the ticket is his.
    if (ticket.status !== queue_ticket_status.WAITING) {
      throw new BadRequestException({ code: 'QUEUE_TICKET_NOT_WAITING', message: 'Only waiting tickets can be reassigned' });
    }
    await this.queueRepo.updateTicket(ticketId, { assignedDoctorId: doctorId } as any);
    await this.eventPublisher.publishQueue('queue:ticketAssigned', {
      sessionId: ticket.queueSessionId,
      branchId: ticket.queueSession?.branchId,
      ticketId,
      doctorId,
    });
    return this.queueRepo.getTicket(ticketId);
  }

  /** Links a ticket to its patient record (old tickets / walk-ins typed by hand). */
  async ensureTicketPatient(ticketId: string): Promise<QueueTicketEntity> {
    const ticket = await this.getTicketOrFail(ticketId);
    if (ticket.patientId) return ticket;
    const session = ticket.queueSession ?? (await this.queueRepo.getSession(ticket.queueSessionId));
    const { patient } = await this.patientResolver.resolveOrCreate({
      branchId: session?.branchId,
      doctorId: session?.doctorId || ticket.assignedDoctorId,
      userId: ticket.userId,
      fullName: ticket.patientName,
      phone: ticket.patientPhone,
      birthDate: ticket.patientBirthDate as any,
    });
    await this.queueRepo.updateTicket(ticketId, { patientId: patient.id, userId: ticket.userId ?? patient.userId ?? null } as any);
    return this.queueRepo.getTicket(ticketId);
  }

  // ==================== Session Management ====================

  /**
   * Staff open the queue of today (button "open" / "new session").
   * - Shared branch: always the facility queue (a doctor queue there would be
   *   invisible, and would block the next agenda mode switch).
   * - Per-doctor branch: that doctor's queue (doctorId required).
   * - One queue per doctor (or facility) per day keeps the day's ticket numbers:
   *   opening again the same day reopens it (numbers continue); paused or not
   *   yet opened (night tickets) → open. A past day cannot be reopened.
   */
  async openQueue(dto: CreateQueueSessionDto, userId: string): Promise<QueueSessionEntity> {
    const today = algeriaNow().date;
    const date = dto.date || today;

    const branch = await this.branchRepo.findOne({ where: { id: dto.branchId } });
    if (!branch) throw new NotFoundException('Branch not found');
    const shared = isSharedBranch(branch);
    const doctorId = shared ? null : dto.doctorId ?? null;
    if (!shared && !doctorId) {
      throw new BadRequestException({ code: 'QUEUE_DOCTOR_REQUIRED', message: 'Choose the doctor whose queue to open' });
    }
    if (date < today) {
      throw new BadRequestException({ code: 'QUEUE_DAY_OVER', message: 'A past day queue cannot be reopened' });
    }

    // Auto-close leftover active sessions of past days for this queue
    try {
      const pastActive = await this.queueRepo.findSessions({ branchId: dto.branchId, doctorId: doctorId ?? undefined } as any);
      for (const s of pastActive) {
        if ((s.doctorId ?? null) !== doctorId) continue;
        if (s.date < date && (s.status === queue_session_status.OPEN || s.status === queue_session_status.PAUSED)) {
          this.logger.log(`Auto-closing leftover session ${s.id} from ${s.date}`);
          await this.closeQueue(s.id);
        }
      }
    } catch (err) {
      this.logger.warn(`Failed to auto-close leftover sessions: ${err.message}`);
    }

    const session = doctorId
      ? await this.queueRepo.findOrCreateSession(doctorId, dto.branchId, branch.clinicId, date, userId)
      : await this.queueRepo.findOrCreateBranchSession(branch.clinicId, dto.branchId, date, userId, queue_session_status.OPEN);

    if (session.status !== queue_session_status.OPEN) {
      // closed earlier today → reopened (ticket numbers continue); paused / not opened yet → open
      await this.queueRepo.updateSession(session.id, {
        status: queue_session_status.OPEN,
        closedAt: null,
        ...(session.openedAt ? {} : { openedAt: new Date(), openedBy: userId }),
      } as any);
    }

    // Average service time from past visits (doctor queues)
    if (doctorId && (!session.avgServiceTimeMinutes || session.avgServiceTimeMinutes <= 0)) {
      try {
        const historicalAvg = await this.visitService.getAverageConsultationDuration(branch.clinicId, doctorId, dto.branchId);
        if (historicalAvg > 0) await this.queueRepo.updateSession(session.id, { avgServiceTimeMinutes: historicalAvg });
      } catch (err) {
        this.logger.warn(`Failed to seed historical avg time for session ${session.id}: ${err.message}`);
      }
    }

    const settings = branch.branchQueueSettings;
    if (settings?.holdBehavior) {
      await this.queueRepo.updateSession(session.id, { holdBehavior: settings.holdBehavior as queue_hold_behavior });
    }

    await this.eventPublisher.publishQueue('queue:sessionOpened', { sessionId: session.id, branchId: dto.branchId, doctorId, date });
    this.logger.log(`Queue session opened: ${session.id} (${doctorId ? `doctor ${doctorId}` : 'shared'}) at branch ${dto.branchId}`);
    return this.queueRepo.getSession(session.id);
  }

  async pauseQueue(sessionId: string): Promise<QueueSessionEntity> {
    const session = await this.getSessionOrFail(sessionId);
    if (session.status !== queue_session_status.OPEN) {
      throw new BadRequestException({ code: 'QUEUE_PAUSE_NOT_OPEN', message: 'Can only pause OPEN sessions' });
    }
    const updated = await this.queueRepo.updateSession(sessionId, {
      status: queue_session_status.PAUSED,
    });
    await this.eventPublisher.publishQueue('queue:sessionPaused', {
      sessionId,
      branchId: session.branchId,
    });
    return updated;
  }

  async resumeQueue(sessionId: string): Promise<QueueSessionEntity> {
    const session = await this.getSessionOrFail(sessionId);
    if (session.status !== queue_session_status.PAUSED) {
      throw new BadRequestException({ code: 'QUEUE_RESUME_NOT_PAUSED', message: 'Can only resume PAUSED sessions' });
    }
    const updated = await this.queueRepo.updateSession(sessionId, {
      status: queue_session_status.OPEN,
    });
    await this.eventPublisher.publishQueue('queue:sessionResumed', {
      sessionId,
      branchId: session.branchId,
    });
    return updated;
  }

  async closeQueue(sessionId: string): Promise<QueueSessionEntity> {
    const session = await this.getSessionOrFail(sessionId);
    if (session.status === queue_session_status.CLOSED) {
      throw new BadRequestException({ code: 'QUEUE_ALREADY_CLOSED', message: 'Session is already closed' });
    }
    const updated = await this.queueRepo.updateSession(sessionId, {
      status: queue_session_status.CLOSED,
      closedAt: new Date(),
    });
    await this.eventPublisher.publishQueue('queue:sessionClosed', {
      sessionId,
      branchId: session.branchId,
    });

    // Notify all WAITING patients that the queue session has been closed
    try {
      const tickets = await this.queueRepo.getTicketsBySession(sessionId);
      const waitingTickets = (tickets || []).filter(
        (t) => t.status === queue_ticket_status.WAITING && t.userId,
      );
      for (const ticket of waitingTickets) {
        this.eventEmitter.emit('queue.session.closed', {
          eventName: 'queue.session.closed',
          ticketId: ticket.id,
          sessionId,
          patientId: ticket.userId,
          channels: [NotificationChannel.IN_APP],
          context: {
            ticketNumber: ticket.ticketDisplay,
            clinicName: session.clinic?.name || 'Clinic',
          },
          data: { ticketId: ticket.id, sessionId },
        });
      }
    } catch (err) {
      this.logger.warn(
        `Failed to notify waiting patients on session close: ${err.message}`,
      );
    }

    return updated;
  }

  async getSession(sessionId: string): Promise<QueueSessionEntity> {
    return this.getSessionOrFail(sessionId);
  }

  async getSessionWithTickets(sessionId: string) {
    const session = await this.queueRepo.getSessionWithTickets(sessionId);
    if (!session) throw new NotFoundException('Session not found');

    if (session.tickets) {
      session.tickets.sort((a, b) => {
        const activeStatuses = [
          queue_ticket_status.IN_PROGRESS,
          queue_ticket_status.CALLED,
          queue_ticket_status.WAITING,
        ];
        const aActive = activeStatuses.indexOf(a.status);
        const bActive = activeStatuses.indexOf(b.status);
        if (aActive !== -1 && bActive !== -1) {
          if (aActive !== bActive) return aActive - bActive;
          return (
            a.priorityScore - b.priorityScore ||
            a.joinedAt.getTime() - b.joinedAt.getTime()
          );
        }
        if (aActive !== -1) return -1;
        if (bActive !== -1) return 1;
        return a.joinedAt.getTime() - b.joinedAt.getTime();
      });
    }
    return session;
  }

  async listSessions(filters: QueueFilterDto): Promise<QueueSessionEntity[]> {
    return this.queueRepo.findSessions({
      branchId: filters.branchId,
      doctorId: filters.doctorId,
      date: filters.date,
      status: filters.sessionStatus,
    });
  }

  // ==================== Ticket Operations ====================

  /**
   * @param opts.displaySuffix  center queues (no doctor): destination code
   *   printed in the ticket number, e.g. "SCAN" -> "N-007-SCAN". Doctor
   *   callers never pass it.
   */
  async joinQueue(
    dto: JoinQueueDto,
    userId?: string,
    opts?: { displaySuffix?: string },
  ): Promise<QueueTicketEntity> {
    let session: QueueSessionEntity;
    if (dto.queueSessionId) {
      session = await this.getSessionOrFail(dto.queueSessionId);
    } else if (dto.branchId && !dto.doctorId) {
      // Shared branch: one queue for the whole branch.
      if (dto.date) {
        session = await this.getOrOpenBranchSession(dto.branchId, undefined, dto.date);
      } else {
        const branch = await this.branchRepo.findOne({ where: { id: dto.branchId } });
        if (!branch) throw new NotFoundException('Branch not found');
        if (!isSharedBranch(branch)) throw new BadRequestException({ code: 'QUEUE_PER_DOCTOR_BRANCH', message: 'This branch uses one queue per doctor' });
        session = await this.sessionForNewTicket(branch, null);
      }
    } else if (dto.doctorId && dto.branchId) {
      const branch = await this.branchRepo.findOne({
        where: { id: dto.branchId },
      });
      if (!branch) throw new NotFoundException('Branch not found');
      if (dto.date) {
        const initial = await this.initialStatusFor(branch, dto.doctorId, dto.date);
        session = await this.queueRepo.findOrCreateSession(dto.doctorId, dto.branchId, branch.clinicId, dto.date, undefined, initial);
      } else {
        // today while the doctor still works today, else his next working day
        session = await this.sessionForNewTicket(branch, dto.doctorId);
      }
    } else {
      throw new BadRequestException(
        'Provide queueSessionId, branchId (shared queue) or doctorId + branchId',
      );
    }

    if (session.status === queue_session_status.CLOSED) {
      throw new BadRequestException({ code: 'QUEUE_CLOSED', message: 'Queue session is closed' });
    }
    await this.availability.assertOpen(
      {
        clinicId: session.clinicId,
        branchId: session.branchId,
        doctorId: session.doctorId || null,
        serviceId: (session as any).serviceId || null,
      },
      String(session.date).slice(0, 10),
    );

    const branch = await this.branchRepo.findOne({
      where: { id: session.branchId },
    });
    if (branch?.branchQueueSettings?.maxQueueSize) {
      const waitingCount = (await this.queueRepo.getWaitingTickets(session.id))
        .length;
      if (waitingCount >= branch.branchQueueSettings.maxQueueSize) {
        throw new BadRequestException({ code: 'QUEUE_FULL', message: 'Queue is full' });
      }
    }

    let priorityScore = 3;
    let priorityCode = 'N';
    if (dto.priorityCategoryId) {
      const category = await this.queueRepo.findPriorityCategory(
        dto.priorityCategoryId,
      );
      if (category) {
        priorityScore = category.priorityScore;
        priorityCode = category.code;
      }
    } else {
      const defaultCat = await this.queueRepo.findDefaultPriorityCategory(
        session.clinicId,
      );
      if (defaultCat) {
        priorityScore = defaultCat.priorityScore;
        priorityCode = defaultCat.code;
        dto.priorityCategoryId = defaultCat.id;
      }
    }

    // Every ticket points at a real patient record (existing one when the
    // person is already known: same id, account, or same phone + name), so the
    // doctor can start the consultation straight from the queue.
    if (dto.patientFirstName || dto.patientLastName) {
      dto.patientName = `${dto.patientFirstName ?? ''} ${dto.patientLastName ?? ''}`.trim() || dto.patientName;
    }
    if (dto.patientId || userId || dto.patientName) {
      try {
        const { patient } = await this.patientResolver.resolveOrCreate({
          firstName: dto.patientFirstName,
          lastName: dto.patientLastName,
          branchId: session.branchId,
          doctorId: session.doctorId,
          patientId: dto.patientId,
          userId,
          fullName: dto.patientName,
          phone: dto.patientPhone,
          birthDate: dto.patientBirthDate,
        });
        dto.patientId = patient.id;
        if (!userId && patient.userId) userId = patient.userId;
        if (!dto.patientName) dto.patientName = `${patient.firstName ?? ''} ${patient.lastName ?? ''}`.trim() || undefined;
      } catch (e: any) {
        this.logger.warn(`[joinQueue] patient not resolved: ${e?.message}`);
      }
    }

    // 1. Check logged-in user / registered patient active tickets
    if (userId || dto.patientId) {
      const hasActive = await this.queueRepo.hasActiveDayTicket(session.id, {
        userId,
        patientId: dto.patientId,
      });
      if (hasActive) {
        throw new ConflictException({ code: 'QUEUE_ALREADY_HAS_TICKET', message: 'You already have an active ticket with this doctor today.' });
      }
    }

    // 2. Check guest bookings by phone
    if (!userId && !dto.patientId && dto.patientPhone) {
      const activeTickets = await this.queueRepo.getActiveTickets(session.id, [
        queue_ticket_status.WAITING,
        queue_ticket_status.CALLED,
        queue_ticket_status.IN_PROGRESS,
        queue_ticket_status.ON_HOLD,
      ]);
      const hasPhoneConflict = activeTickets.some(
        (t) => t.patientPhone === dto.patientPhone,
      );
      if (hasPhoneConflict) {
        throw new ConflictException({ code: 'QUEUE_PHONE_HAS_TICKET', message: 'A ticket with this phone number already exists for this doctor today.' });
      }
    }

    const ticketNumber = await this.queueRepo.getNextTicketNumber(session.id);

    const fullSession = await this.queueRepo.getSession(session.id);
    // Doctor sessions: unchanged ("N-001-DrName"). Center queues (radiology,
    // no doctor): the destination code ("N-001-SCAN").
    const ticketDisplay = fullSession.doctorId
      ? `${priorityCode}-${String(ticketNumber).padStart(3, '0')}-Dr${fullSession.doctor?.user?.lastName || 'Doctor'}`
      : fullSession.ownerType === 'BRANCH'
        ? `${priorityCode}-${String(ticketNumber).padStart(3, '0')}`
        : `${priorityCode}-${String(ticketNumber).padStart(3, '0')}-${opts?.displaySuffix || 'IMG'}`;

    const position = await this.queueRepo.getWaitingTickets(session.id);
    const estimatedWait = this.calculateEstimatedWait(
      fullSession.avgServiceTimeMinutes,
      position.length + 1,
    );

    let ticket: QueueTicketEntity;
    try {
      ticket = await this.queueRepo.createTicket({
        queueSessionId: session.id,
        patientId: dto.patientId,
        userId: userId,
        appointmentId: dto.appointmentId,
        ticketNumber,
        ticketDisplay,
        priorityCategoryId: dto.priorityCategoryId,
        priorityScore,
        entryType: dto.entryType,
        patientName: dto.patientName,
        patientPhone: dto.patientPhone,
        patientBirthDate: dto.patientBirthDate
          ? new Date(dto.patientBirthDate)
          : null,
        joinedAt: new Date(),
        estimatedWaitMinutes: estimatedWait,
        notes: dto.notes,
        isOnlineJoin: dto.entryType === queue_entry_type.ONLINE_REMOTE,
        hasArrived: true,
        positionInQueue: position.length + 1,
      });
    } catch (error) {
      if (
        error.code === '23505' ||
        error.message?.includes('uq_active_ticket_per_user_session') ||
        error.message?.includes('uq_active_ticket_per_patient_session')
      ) {
        throw new ConflictException({ code: 'QUEUE_ALREADY_HAS_TICKET', message: 'You already have an active ticket with this doctor today.' });
      }
      throw error;
    }

    await this.queueRepo.recalculatePositions(session.id);

    this.logger.log(
      `[joinQueue] About to emit queue:ticketAdded for ticketId=${ticket.id}, sessionId=${session.id}`,
    );
    await this.eventPublisher.publishQueue('queue:ticketAdded', {
      sessionId: session.id,
      branchId: session.branchId,
      ticketId: ticket.id,
      ticketDisplay,
      position: position.length + 1,
      patientName: ticket.patientName,
    });
    this.logger.log(
      `[joinQueue] Emitted queue:ticketAdded for ticketId=${ticket.id}, sessionId=${session.id}`,
    );

    this.logger.log(
      `Ticket created: ${ticketDisplay} in session ${session.id}`,
    );
    return this.queueRepo.getTicket(ticket.id);
  }

  /**
   * resolvedCallerPatientId: set only by ActingPatientGuard when the caller
   * takes a ticket for a family member they hold BOOK rights on. The body's
   * patientId is still always discarded.
   */
  async joinOnline(
    dto: OnlineJoinQueueDto,
    userId: string,
    resolvedCallerPatientId?: string,
  ): Promise<QueueTicketEntity> {
    let branchId = dto.branchId;
    let doctorId = dto.doctorId ?? null;
    if (dto.queueSessionId) {
      const session = await this.getSessionOrFail(dto.queueSessionId);
      branchId = session.branchId;
      doctorId = session.doctorId ?? doctorId;
    }

    // The owner chose appointments only (branch, or this doctor)
    if (branchId && !allowsQueue(await resolveBookingMode(this.dataSource, branchId, doctorId))) {
      throw new ConflictException({ code: 'QUEUE_APPOINTMENTS_ONLY', message: 'This doctor takes patients by appointment, not queue tickets' });
    }

    if (branchId) {
      const branch = await this.branchRepo.findOne({
        where: { id: branchId },
      });
      if (
        branch?.branchQueueSettings &&
        branch.branchQueueSettings.onlineJoinEnabled === false
      ) {
        throw new BadRequestException({ code: 'QUEUE_ONLINE_DISABLED', message: 'Online queue join is not enabled for this branch' });
      }
    }

    dto.entryType = queue_entry_type.ONLINE_REMOTE;
    // An online ticket is always for the caller: never let the client attach
    // it to another patient record (the record is linked from the account).
    delete (dto as any).patientId;
    delete (dto as any).appointmentId;

    // Fetch user profile to populate ticket details
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (user) {
      dto.patientName =
        `${user.firstName || ''} ${user.lastName || ''}`.trim() || undefined;
      dto.patientPhone = user.phoneNumber || undefined;
      // Note: UserEntity doesn't seem to have a birthDate, so we leave it as is
      // or map from another profile relation if it exists, but for now we set what we have
    }

    let ticketUserId: string | undefined = userId;
    if (resolvedCallerPatientId) {
      // Ticket for the family member; the caller's phone stays the contact.
      const { patient } = await this.patientResolver.resolveOrCreate({
        patientId: resolvedCallerPatientId,
      });
      (dto as any).patientId = patient.id;
      dto.patientName =
        `${patient.firstName ?? ''} ${patient.lastName ?? ''}`.trim() || dto.patientName;
      ticketUserId = patient.userId ?? undefined;
    }

    const ticket = await this.joinQueue(dto, ticketUserId);

    // Send bilingual SMS confirmation for online ticket
    if (dto.patientPhone) {
      const ticketNum =
        ticket.ticketDisplay || String(ticket.ticketNumber).padStart(3, '0');
      const estWait = ticket.estimatedWaitMinutes || 0;
      this.smsService.sendSms(
        dto.patientPhone,
        `مرحبا، رقم تذكرتك هو ${ticketNum}. وقت الانتظار المتوقع: ${estWait} دقيقة / Bonjour, votre numéro est ${ticketNum}. Attente estimée: ${estWait} min`,
      );
    }

    return this.queueRepo.getTicket(ticket.id);
  }

  // checkInOnlinePatient removed — online tickets now join as WAITING directly, same as walk-in.
  // entryType ONLINE_REMOTE is preserved as a label.

  // ==================== Queue Flow ====================

  /**
   * @param ticketId  optional: call this waiting ticket instead of the head
   *   of the queue (center queues call the next patient for one exam type).
   *   Doctor queues never pass it.
   */
  async callNext(
    sessionId: string,
    calledBy: string,
    ticketId?: string,
  ): Promise<QueueTicketEntity | null> {
    const session = await this.getSessionOrFail(sessionId);
    if (session.status !== queue_session_status.OPEN) {
      throw new BadRequestException({ code: 'QUEUE_NOT_OPEN', message: 'Queue session is not open' });
    }

    let nextTicket = await this.queueRepo.findNextInQueue(sessionId);
    if (ticketId) {
      const picked = await this.queueRepo.getTicket(ticketId);
      if (!picked || picked.queueSessionId !== sessionId || picked.status !== queue_ticket_status.WAITING) {
        throw new BadRequestException({ code: 'QUEUE_TICKET_NOT_WAITING', message: 'Ticket is not waiting in this queue' });
      }
      nextTicket = picked;
    }
    if (!nextTicket) {
      return null;
    }

    const updated = await this.queueRepo.updateTicket(nextTicket.id, {
      status: queue_ticket_status.CALLED,
      calledAt: new Date(),
      calledBy,
    });

    await this.queueRepo.recalculatePositions(sessionId);

    await this.eventPublisher.publishQueue('queue:ticketCalled', {
      sessionId,
      branchId: session.branchId,
      ticketId: nextTicket.id,
      ticketDisplay: nextTicket.ticketDisplay,
      patientId: nextTicket.patientId,
      userId: nextTicket.userId,
    });

    // Notification: your turn has been called (a family member's ticket
    // without an account reaches their guardians through the listener).
    if (nextTicket.userId || nextTicket.patientId) {
      // Use short ticket number (zero-padded), clinic name, and doctor name
      const shortTicketNumber = String(nextTicket.ticketNumber).padStart(
        3,
        '0',
      );
      const clinicName = session.clinic?.name || 'العيادة';
      const doctorName = session.doctor?.user
        ? `${session.doctor.user.firstName || ''} ${session.doctor.user.lastName || ''}`.trim()
        : 'الطبيب';
      this.eventEmitter.emit('queue.ticket.called', {
        eventName: 'queue.ticket.called',
        ticketId: nextTicket.id,
        sessionId,
        branchId: session.branchId,
        patientId: nextTicket.userId, // This maps to the user's ID
        channels: [NotificationChannel.IN_APP],
        context: {
          ticketNumber: shortTicketNumber,
          clinicName,
          doctorName,
        },
        data: { ticketId: nextTicket.id, sessionId },
      });
    }

    const nextInLine = await this.queueRepo.findNextInQueue(sessionId);
    if (nextInLine) {
      await this.eventPublisher.publishQueue('queue:turnApproaching', {
        sessionId,
        ticketId: nextInLine.id,
        ticketDisplay: nextInLine.ticketDisplay,
        userId: nextInLine.userId,
        position: 1,
      });

      // Notification: your turn is approaching
      if (nextInLine.userId) {
        this.eventEmitter.emit('queue.turn.approaching', {
          eventName: 'queue.turn.approaching',
          ticketId: nextInLine.id,
          sessionId,
          patientId: nextInLine.userId, // This maps to the user's ID
          channels: [NotificationChannel.IN_APP],
          context: { ticketNumber: nextInLine.ticketDisplay, position: 1 },
          data: { ticketId: nextInLine.id, sessionId },
        });
      }
    }

    // SMS approaching alert for ticket at position 2 (2 positions away from being called)
    const waitingTickets = await this.queueRepo.getWaitingTickets(sessionId);
    if (waitingTickets.length >= 2) {
      const ticketAt2 = waitingTickets[1]; // index 1 = 2nd in line
      if (ticketAt2?.patientPhone && !ticketAt2.approachingSmsSent) {
        const ticketNum =
          ticketAt2.ticketDisplay ||
          String(ticketAt2.ticketNumber).padStart(3, '0');
        this.smsService.sendSms(
          ticketAt2.patientPhone,
          `دورك قريب، رقمك ${ticketNum} / Votre tour approche, numéro ${ticketNum}`,
        );
        await this.queueRepo.updateTicket(ticketAt2.id, {
          approachingSmsSent: true,
        });
      }
    }

    this.logger.log(
      `Ticket called: ${nextTicket.ticketDisplay} in session ${sessionId}`,
    );
    return updated;
  }

  async startService(ticketId: string, callerUserId?: string): Promise<QueueTicketEntity> {
    let ticket = await this.getTicketOrFail(ticketId);
    if (![queue_ticket_status.CALLED, queue_ticket_status.WAITING].includes(ticket.status)) {
      throw new BadRequestException({ code: 'QUEUE_TICKET_CANT_START', message: 'Can only start service on waiting or called tickets' });
    }
    // Make sure the consultation can open on a real patient record.
    if (!ticket.patientId) {
      try {
        ticket = await this.ensureTicketPatient(ticketId);
      } catch (e: any) {
        this.logger.warn(`[startService] patient not resolved for ${ticketId}: ${e?.message}`);
      }
    }
    const session = await this.queueRepo.getSession(ticket.queueSessionId);
    const callerDoctorId = await this.doctorIdOfUser(callerUserId);
    const now = new Date();
    const patch: any = { status: queue_ticket_status.IN_PROGRESS, serviceStartAt: now };
    if (ticket.status === queue_ticket_status.WAITING) {
      patch.calledAt = now;
      patch.calledBy = callerUserId ?? null;
    }
    // Shared queue: whoever starts the patient takes him.
    if (!session.doctorId && callerDoctorId && !ticket.assignedDoctorId) patch.assignedDoctorId = callerDoctorId;

    const updated = await this.queueRepo.updateTicket(ticketId, patch);
    if (ticket.status === queue_ticket_status.WAITING) await this.queueRepo.recalculatePositions(ticket.queueSessionId);

    await this.eventPublisher.publishQueue('queue:ticketServiceStarted', {
      sessionId: ticket.queueSessionId,
      branchId: ticket.queueSession?.branchId,
      ticketId,
      status: queue_ticket_status.IN_PROGRESS,
      userId: ticket.userId,
    });

    // Notification: your consultation has started
    if (ticket.userId) {
      this.eventEmitter.emit('queue.ticket.service.started', {
        eventName: 'queue.ticket.service.started',
        ticketId: ticket.id,
        sessionId: ticket.queueSessionId,
        branchId: ticket.queueSession?.branchId,
        patientId: ticket.userId,
        channels: [NotificationChannel.IN_APP],
        context: { ticketNumber: ticket.ticketDisplay },
        data: { ticketId: ticket.id, sessionId: ticket.queueSessionId },
      });
    }

    // Prescriptions are written in the consultation (visit), not on the ticket.
    return updated;
  }

  async completeService(ticketId: string): Promise<QueueTicketEntity> {
    const ticket = await this.getTicketOrFail(ticketId);
    if (ticket.status !== queue_ticket_status.IN_PROGRESS) {
      throw new BadRequestException({ code: 'QUEUE_TICKET_CANT_COMPLETE', message: 'Can only complete IN_PROGRESS tickets' });
    }

    const now = new Date();
    const serviceTime = ticket.serviceStartAt
      ? (now.getTime() - ticket.serviceStartAt.getTime()) / 60000
      : 0;

    const updated = await this.queueRepo.updateTicket(ticketId, {
      status: queue_ticket_status.COMPLETED,
      serviceEndAt: now,
    });

    const session = await this.queueRepo.getSession(ticket.queueSessionId);
    const newTotalServed = session.totalServed + 1;
    const newAvg =
      (session.avgServiceTimeMinutes * session.totalServed + serviceTime) /
      newTotalServed;

    await this.queueRepo.updateSession(ticket.queueSessionId, {
      totalServed: newTotalServed,
      avgServiceTimeMinutes: Math.round(newAvg * 100) / 100,
    });

    await this.queueRepo.recalculatePositions(ticket.queueSessionId);

    await this.eventPublisher.publishQueue('queue:ticketCompleted', {
      sessionId: ticket.queueSessionId,
      branchId: session.branchId,
      ticketId,
    });

    const branch = await this.branchRepo.findOne({
      where: { id: session.branchId },
    });
    if (branch?.branchQueueSettings?.autoCallNext) {
      if (session.ownerType === 'BRANCH') {
        await this.callNextShared(session.branchId, ticket.calledBy, ticket.assignedDoctorId).catch(() => null);
      } else {
        await this.callNext(ticket.queueSessionId, ticket.calledBy);
      }
    }

    return updated;
  }

  async markNoShow(ticketId: string): Promise<QueueTicketEntity> {
    const ticket = await this.getTicketOrFail(ticketId);
    if (
      ticket.status !== queue_ticket_status.CALLED &&
      ticket.status !== queue_ticket_status.WAITING
    ) {
      throw new BadRequestException({ code: 'QUEUE_TICKET_CANT_NOSHOW', message: 'Can only mark CALLED or WAITING tickets as NO_SHOW' });
    }

    const updated = await this.queueRepo.updateTicket(ticketId, {
      status: queue_ticket_status.NO_SHOW,
    });


    const session = await this.queueRepo.getSession(ticket.queueSessionId);
    await this.queueRepo.updateSession(ticket.queueSessionId, {
      totalNoShow: session.totalNoShow + 1,
    });

    await this.queueRepo.recalculatePositions(ticket.queueSessionId);

    await this.eventPublisher.publishQueue('queue:ticketNoShow', {
      sessionId: ticket.queueSessionId,
      branchId: session.branchId,
      ticketId,
    });

    return updated;
  }

  async skipTicket(ticketId: string): Promise<QueueTicketEntity> {
    const ticket = await this.getTicketOrFail(ticketId);
    if (
      ticket.status !== queue_ticket_status.WAITING &&
      ticket.status !== queue_ticket_status.CALLED
    ) {
      throw new BadRequestException({ code: 'QUEUE_TICKET_CANT_SKIP', message: 'Can only skip WAITING or CALLED tickets' });
    }

    const updated = await this.queueRepo.updateTicket(ticketId, {
      status: queue_ticket_status.SKIPPED,
    });


    const session = await this.queueRepo.getSession(ticket.queueSessionId);
    await this.queueRepo.updateSession(ticket.queueSessionId, {
      totalSkipped: session.totalSkipped + 1,
    });

    await this.queueRepo.recalculatePositions(ticket.queueSessionId);

    await this.eventPublisher.publishQueue('queue:ticketSkipped', {
      sessionId: ticket.queueSessionId,
      branchId: session.branchId,
      ticketId,
    });

    return updated;
  }

  async putOnHold(
    ticketId: string,
    dto: HoldTicketDto,
  ): Promise<QueueTicketEntity> {
    const ticket = await this.getTicketOrFail(ticketId);
    if (
      ticket.status !== queue_ticket_status.WAITING &&
      ticket.status !== queue_ticket_status.CALLED &&
      ticket.status !== queue_ticket_status.IN_PROGRESS
    ) {
      throw new BadRequestException({ code: 'QUEUE_TICKET_CANT_HOLD', message: 'Can only put WAITING, CALLED, or IN_PROGRESS tickets on hold' });
    }

    const updated = await this.queueRepo.updateTicket(ticketId, {
      status: queue_ticket_status.ON_HOLD,
      holdAt: new Date(),
      holdReason: dto.holdReason,
    });

    await this.queueRepo.recalculatePositions(ticket.queueSessionId);

    await this.eventPublisher.publishQueue('queue:ticketOnHold', {
      sessionId: ticket.queueSessionId,
      ticketId,
      holdReason: dto.holdReason,
    });

    return updated;
  }

  async resumeFromHold(ticketId: string): Promise<QueueTicketEntity> {
    const ticket = await this.getTicketOrFail(ticketId);
    if (ticket.status !== queue_ticket_status.ON_HOLD) {
      throw new BadRequestException({ code: 'QUEUE_TICKET_NOT_ON_HOLD', message: 'Ticket is not ON_HOLD' });
    }

    const session = await this.queueRepo.getSession(ticket.queueSessionId);
    const holdBehavior = session.holdBehavior;

    let updated: QueueTicketEntity;

    switch (holdBehavior) {
      case queue_hold_behavior.KEEP_POSITION:
        updated = await this.queueRepo.updateTicket(ticketId, {
          status: queue_ticket_status.WAITING,
          holdAt: null,
          holdReason: null,
        });
        break;

      case queue_hold_behavior.GO_TO_END:
        updated = await this.queueRepo.updateTicket(ticketId, {
          status: queue_ticket_status.WAITING,
          joinedAt: new Date(),
          holdAt: null,
          holdReason: null,
        });
        break;

      case queue_hold_behavior.NEW_TICKET:
        await this.queueRepo.updateTicket(ticketId, {
          status: queue_ticket_status.CANCELLED,
          holdAt: null,
          holdReason: null,
        });

        const ticketNumber = await this.queueRepo.getNextTicketNumber(
          ticket.queueSessionId,
        );
        const fullSession = await this.queueRepo.getSession(
          ticket.queueSessionId,
        );
        const doctorLastName = fullSession.doctor?.user?.lastName || 'Doctor';
        const priorityCode = ticket.priorityCategory?.code || 'N';
        const ticketDisplay = `${priorityCode}-${String(ticketNumber).padStart(3, '0')}-Dr${doctorLastName}`;

        updated = await this.queueRepo.createTicket({
          queueSessionId: ticket.queueSessionId,
          patientId: ticket.patientId,
          userId: ticket.userId,
          appointmentId: ticket.appointmentId,
          ticketNumber,
          ticketDisplay,
          priorityCategoryId: ticket.priorityCategoryId,
          priorityScore: ticket.priorityScore,
          entryType: ticket.entryType,
          patientName: ticket.patientName,
          patientPhone: ticket.patientPhone,
          joinedAt: new Date(),
          patientBirthDate: ticket.patientBirthDate,
          notes: ticket.notes,
          isOnlineJoin: ticket.isOnlineJoin,
          hasArrived: ticket.hasArrived,
        });
        break;

      default:
        updated = await this.queueRepo.updateTicket(ticketId, {
          status: queue_ticket_status.WAITING,
          holdAt: null,
          holdReason: null,
        });
    }

    await this.queueRepo.recalculatePositions(ticket.queueSessionId);

    await this.eventPublisher.publishQueue('queue:ticketResumed', {
      sessionId: ticket.queueSessionId,
      ticketId: updated.id,
      holdBehavior,
    });

    return this.queueRepo.getTicket(updated.id);
  }

  async cancelTicket(ticketId: string): Promise<QueueTicketEntity> {
    const ticket = await this.getTicketOrFail(ticketId);
    if (
      ticket.status === queue_ticket_status.COMPLETED ||
      ticket.status === queue_ticket_status.CANCELLED
    ) {
      throw new BadRequestException({ code: 'QUEUE_TICKET_FINISHED', message: 'Ticket is already completed or cancelled' });
    }

    const updated = await this.queueRepo.updateTicket(ticketId, {
      status: queue_ticket_status.CANCELLED,
    });

    await this.queueRepo.recalculatePositions(ticket.queueSessionId);

    await this.eventPublisher.publishQueue('queue:ticketCancelled', {
      sessionId: ticket.queueSessionId,
      ticketId,
    });

    // Notify patient that their ticket was cancelled
    if (ticket.userId) {
      this.eventEmitter.emit('queue.ticket.cancelled', {
        eventName: 'queue.ticket.cancelled',
        ticketId,
        sessionId: ticket.queueSessionId,
        patientId: ticket.userId,
        channels: [NotificationChannel.IN_APP],
        context: {
          ticketNumber: ticket.ticketDisplay,
          clinicName: ticket.queueSession?.clinic?.name || 'Clinic',
        },
        data: { ticketId },
      });
    }

    return updated;
  }

  // ==================== Transfer ====================

  async transferTicket(
    ticketId: string,
    dto: TransferTicketDto,
  ): Promise<QueueTicketEntity> {
    const ticket = await this.getTicketOrFail(ticketId);
    const targetSession = await this.getSessionOrFail(dto.targetQueueSessionId);

    if (targetSession.status === queue_session_status.CLOSED) {
      throw new BadRequestException({ code: 'QUEUE_TARGET_CLOSED', message: 'Target queue session is closed' });
    }

    const ticketNumber = await this.queueRepo.getNextTicketNumber(
      targetSession.id,
    );
    const fullSession = await this.queueRepo.getSession(targetSession.id);
    const doctorLastName = fullSession.doctor?.user?.lastName || 'Doctor';
    const priorityCode = ticket.priorityCategory?.code || 'N';
    const ticketDisplay = `${priorityCode}-${String(ticketNumber).padStart(3, '0')}-Dr${doctorLastName}`;

    await this.queueRepo.updateTicket(ticketId, {
      status: queue_ticket_status.TRANSFERRED,
      notes: `Transferred to session ${targetSession.id}. Reason: ${dto.reason || 'N/A'}`,
    });

    const newTicket = await this.queueRepo.createTicket({
      queueSessionId: targetSession.id,
      patientId: ticket.patientId,
      userId: ticket.userId,
      appointmentId: ticket.appointmentId,
      ticketNumber,
      ticketDisplay,
      priorityCategoryId: ticket.priorityCategoryId,
      priorityScore: ticket.priorityScore,
      entryType: ticket.entryType,
      patientName: ticket.patientName,
      patientPhone: ticket.patientPhone,
      patientBirthDate: ticket.patientBirthDate,
      joinedAt: new Date(),
      notes: `Transferred from session ${ticket.queueSessionId}. ${dto.reason || ''}`,
      isOnlineJoin: ticket.isOnlineJoin,
      hasArrived: ticket.hasArrived,
    });

    await this.queueRepo.recalculatePositions(ticket.queueSessionId);
    await this.queueRepo.recalculatePositions(targetSession.id);

    await this.eventPublisher.publishQueue('queue:ticketTransferred', {
      fromSessionId: ticket.queueSessionId,
      toSessionId: targetSession.id,
      oldTicketId: ticketId,
      newTicketId: newTicket.id,
      ticketDisplay,
    });

    return this.queueRepo.getTicket(newTicket.id);
  }

  // ==================== Doctors' day (pickers) ====================

  /**
   * One line per active doctor of the branch for today, for the doctor pickers
   * of the queue and agenda pages: does he work today, his queue (open /
   * paused / closed, waiting, with a patient) and his appointments.
   * Shared branch: the queue is the branch one; a doctor's numbers are the
   * tickets he took and the bookings in his name.
   */
  async branchDoctorsToday(branchId: string) {
    const branch = await this.branchRepo.findOne({ where: { id: branchId } });
    if (!branch) throw new NotFoundException('Branch not found');
    const shared = isSharedBranch(branch);
    const { date } = algeriaNow();
    const weekday = new Date(`${date}T12:00:00`).getDay();
    const doctors: { id: string }[] = await this.dataSource.query(
      `SELECT doctor_id AS id FROM doctor_branch_associations WHERE branch_id = $1 AND "isActive" = true`,
      [branchId],
    );
    const sessions: { id: string; doctor_id: string | null; status: string }[] = await this.dataSource.query(
      `SELECT id, doctor_id, status::text AS status FROM queue_session
        WHERE branch_id = $1 AND service_id IS NULL AND date = $2::date`,
      [branchId, date],
    );
    const tickets: { doctor_id: string | null; status: string; n: number }[] = await this.dataSource.query(
      `SELECT COALESCE(s.doctor_id, t.assigned_doctor_id) AS doctor_id, t.status::text AS status, count(*)::int AS n
         FROM queue_ticket t JOIN queue_session s ON s.id = t.queue_session_id
        WHERE s.branch_id = $1 AND s.service_id IS NULL AND s.date = $2::date
        GROUP BY 1, 2`,
      [branchId, date],
    );
    const appts: { doctor_id: string; total: number; upcoming: number }[] = await this.dataSource.query(
      `SELECT COALESCE(a.doctor_id, d.doctor_id) AS doctor_id, count(*)::int AS total,
              count(*) FILTER (WHERE s."startTime" >= (now() AT TIME ZONE 'Africa/Algiers')::time)::int AS upcoming
         FROM appointment a JOIN appointment_slot s ON s.id = a.slot_id JOIN appointment_day d ON d.id = s.appointment_day_id
        WHERE d.branch_id = $1 AND d.date = $2::date
          AND a.status::text IN ('PENDING', 'CONFIRMED', 'BOOKED', 'RESCHEDULED', 'CHECKED_IN', 'IN_PROGRESS')
        GROUP BY 1`,
      [branchId, date],
    );
    const sharedSession = sessions.find((x) => !x.doctor_id) ?? null;
    const out = [];
    for (const d of doctors) {
      const own = sessions.find((x) => x.doctor_id === d.id) ?? null;
      const session = shared ? sharedSession : own;
      const mine = tickets.filter((x) => x.doctor_id === d.id);
      const count = (st: string[]) => mine.filter((x) => st.includes(x.status)).reduce((n, x) => n + x.n, 0);
      const windows = await this.hours.windowsFor(branch, d.id, weekday).catch(() => []);
      const a = appts.find((x) => x.doctor_id === d.id);
      out.push({
        doctorId: d.id,
        worksToday: windows.length > 0,
        queue: {
          status: session?.status ?? null,
          // shared queue: unassigned waiting patients belong to nobody yet (not counted per doctor)
          waiting: count(['WAITING', 'ON_HOLD']),
          withPatient: count(['CALLED', 'IN_PROGRESS']),
          served: count(['COMPLETED']),
        },
        appointments: { total: a?.total ?? 0, upcoming: a?.upcoming ?? 0 },
      });
    }
    return { branchId, shared, date, doctors: out };
  }

  // ==================== Agenda mode switch ====================

  /**
   * The branch switched between one shared queue and one queue per doctor.
   * Empty queues of the old layout were closed by the switch; patients still
   * waiting in one are moved here into today's queue of the new layout: same
   * order (joined time kept), same status (a patient with the doctor stays
   * with him), the doctor who took them kept. They get the next numbers of the
   * new queue; the old ticket is marked TRANSFERRED and the old queue closes.
   */
  @OnEvent('branch.mode.changed', { async: true })
  async onBranchModeChanged(p: { branchId: string }) {
    try {
      const moved = await this.carryOverAfterModeSwitch(p.branchId);
      if (moved) this.logger.log(`Mode switch of ${p.branchId}: ${moved} waiting patient(s) moved to the new queues`);
    } catch (e: any) {
      this.logger.error(`Queue carry-over after mode switch failed for ${p.branchId}: ${e?.message}`);
    }
  }

  async carryOverAfterModeSwitch(branchId: string): Promise<number> {
    const branch = await this.branchRepo.findOne({ where: { id: branchId } });
    if (!branch) return 0;
    const shared = isSharedBranch(branch);
    const stale: { id: string; doctor_id: string | null }[] = await this.dataSource.query(
      `SELECT s.id, s.doctor_id FROM queue_session s
        WHERE s.branch_id = $1 AND s.service_id IS NULL AND s.status::text IN ('OPEN', 'PAUSED')
          AND ${staleLayoutCondition(shared ? 'SHARED' : 'PER_DOCTOR')}`,
      [branchId],
    );
    if (!stale.length) return 0;

    let onlyDoctor: string | null = null;
    if (!shared) {
      const docs: { doctor_id: string }[] = await this.dataSource.query(
        `SELECT doctor_id FROM doctor_branch_associations WHERE branch_id = $1 AND "isActive" = true`,
        [branchId],
      );
      if (docs.length === 1) onlyDoctor = docs[0].doctor_id;
    }

    const today = algeriaNow().date;
    const targets = new Map<string, QueueSessionEntity>();
    const target = async (doctorId: string | null) => {
      const key = doctorId ?? 'shared';
      if (!targets.has(key)) {
        let session = doctorId
          ? await this.queueRepo.findOrCreateSession(doctorId, branch.id, branch.clinicId, today, undefined, queue_session_status.OPEN)
          : await this.queueRepo.findOrCreateBranchSession(branch.clinicId, branch.id, today, undefined, queue_session_status.OPEN);
        if (session.status !== queue_session_status.OPEN) {
          // patients are already waiting: their queue is open, whatever the hour
          await this.dataSource.query(
            `UPDATE queue_session SET status = 'OPEN', "closedAt" = NULL, "openedAt" = COALESCE("openedAt", now()) WHERE id = $1`,
            [session.id],
          );
        }
        session = await this.queueRepo.getSession(session.id);
        targets.set(key, session);
      }
      return targets.get(key)!;
    };

    const ticketRepo = this.dataSource.getRepository(QueueTicketEntity);
    let moved = 0;
    for (const old of stale) {
      const tickets = await ticketRepo.find({
        where: { queueSessionId: old.id, status: In(UNSERVED_TICKET as queue_ticket_status[]) },
        relations: ['priorityCategory'],
        order: { priorityScore: 'ASC', joinedAt: 'ASC' },
      });
      for (const t of tickets) {
        const doctorId = shared ? null : (t.assignedDoctorId ?? onlyDoctor);
        if (!shared && !doctorId) continue; // the switch refuses this case; stays where it is
        const to = await target(doctorId);
        const number = await this.queueRepo.getNextTicketNumber(to.id);
        const code = t.priorityCategory?.code || 'N';
        const display = to.doctorId
          ? `${code}-${String(number).padStart(3, '0')}-Dr${to.doctor?.user?.lastName || 'Doctor'}`
          : `${code}-${String(number).padStart(3, '0')}`;
        // the old ticket leaves first: a patient may hold one active ticket per queue only
        await this.queueRepo.updateTicket(t.id, {
          status: queue_ticket_status.TRANSFERRED,
          notes: `Moved to queue ${to.id} (agenda mode changed)`,
        } as any);
        await this.queueRepo.createTicket({
          queueSessionId: to.id,
          patientId: t.patientId,
          userId: t.userId,
          appointmentId: t.appointmentId,
          ticketNumber: number,
          ticketDisplay: display,
          priorityCategoryId: t.priorityCategoryId,
          priorityScore: t.priorityScore,
          status: t.status,
          entryType: t.entryType,
          patientName: t.patientName,
          patientPhone: t.patientPhone,
          patientBirthDate: t.patientBirthDate,
          joinedAt: t.joinedAt,
          calledAt: t.calledAt,
          serviceStartAt: t.serviceStartAt,
          holdAt: t.holdAt,
          holdReason: t.holdReason,
          calledBy: t.calledBy,
          assignedDoctorId: t.assignedDoctorId ?? old.doctor_id ?? null,
          counterNumber: t.counterNumber,
          notes: t.notes,
          isOnlineJoin: t.isOnlineJoin,
          hasArrived: t.hasArrived,
          ancillaryOrderId: t.ancillaryOrderId,
        } as any);
        moved++;
      }
      const [left] = await this.dataSource.query(
        `SELECT count(*)::int AS n FROM queue_ticket WHERE queue_session_id = $1 AND status::text = ANY($2)`,
        [old.id, UNSERVED_TICKET],
      );
      if (!left?.n) {
        await this.dataSource.query(`UPDATE queue_session SET status = 'CLOSED', "closedAt" = now() WHERE id = $1`, [old.id]);
        await this.eventPublisher.publishQueue('queue:sessionClosed', { sessionId: old.id, branchId });
      }
    }
    for (const to of targets.values()) {
      await this.queueRepo.recalculatePositions(to.id);
      await this.eventPublisher.publishQueue('queue:sessionOpened', {
        sessionId: to.id,
        doctorId: to.doctorId,
        branchId,
      });
    }
    return moved;
  }

  // ==================== Query Methods ====================

  async getTicket(ticketId: string): Promise<QueueTicketEntity> {
    return this.getTicketOrFail(ticketId);
  }

  /** byPatient: `userId` is a patient id (acting for a family member). */
  async getMyTickets(userId: string, byPatient = false): Promise<any[]> {
    const tickets = byPatient
      ? await this.queueRepo.getActiveTicketByPatient(userId)
      : await this.queueRepo.getActiveTicketByUser(userId);

    // For each ticket, get the progression (other active tickets in the same session)
    const ticketsWithProgression = await Promise.all(
      tickets.map(async (ticket) => {
        const progression = await this.queueRepo.getActiveTickets(
          ticket.queueSessionId,
          [
            queue_ticket_status.WAITING,
            queue_ticket_status.CALLED,
            queue_ticket_status.IN_PROGRESS,
            queue_ticket_status.ON_HOLD,
          ],
        );
        return {
          ...ticket,
          progression: progression.map((t) => ({
            id: t.id,
            ticketDisplay: t.ticketDisplay,
            status: t.status,
            positionInQueue: t.positionInQueue,
            patientName: t.id === ticket.id ? t.patientName : '***', // Privacy for others
          })),
        };
      }),
    );

    return ticketsWithProgression;
  }

  async getTicketHistory(userId: string, byPatient = false): Promise<QueueTicketEntity[]> {
    return this.queueRepo.getTicketHistoryByUser(userId, byPatient);
  }

  async getMyTicketsByPatient(patientId: string): Promise<QueueTicketEntity[]> {
    return this.queueRepo.getActiveTicketByPatient(patientId);
  }

  async getPosition(
    ticketId: string,
  ): Promise<{ position: number; estimatedWaitMinutes: number }> {
    const ticket = await this.getTicketOrFail(ticketId);
    const position = await this.queueRepo.getQueuePosition(ticketId);
    const session = await this.queueRepo.getSession(ticket.queueSessionId);
    const estimatedWait = this.calculateEstimatedWait(
      session.avgServiceTimeMinutes,
      position,
    );

    return { position, estimatedWaitMinutes: estimatedWait };
  }

  async getDisplayData(branchId: string, doctorId?: string) {
    return this.queueRepo.getDisplayData(branchId, doctorId);
  }

  async getPublicTicketStatus(ticketId: string): Promise<any> {
    const ticket = await this.queueRepo.getTicket(ticketId);
    if (!ticket) {
      throw new NotFoundException('Ticket not found');
    }

    let position = 0;
    let estimatedWaitMinutes = 0;

    if (
      ticket.status === queue_ticket_status.WAITING ||
      ticket.status === queue_ticket_status.CALLED
    ) {
      position = await this.queueRepo.getQueuePosition(ticketId);
      const session = await this.queueRepo.getSession(ticket.queueSessionId);
      estimatedWaitMinutes = this.calculateEstimatedWait(
        session.avgServiceTimeMinutes,
        position,
      );
    }

    const patientName = ticket.patientName || 'Patient';
    const session = await this.queueRepo.getSession(ticket.queueSessionId);

    return {
      id: ticket.id,
      ticketDisplay: ticket.ticketDisplay,
      ticketNumber: ticket.ticketNumber,
      status: ticket.status,
      entryType: ticket.entryType,
      priorityScore: ticket.priorityScore,
      joinedAt: ticket.joinedAt,
      calledAt: ticket.calledAt,
      serviceStartAt: ticket.serviceStartAt,
      serviceEndAt: ticket.serviceEndAt,
      patientName: patientName,
      patientPhone: ticket.patientPhone,
      position,
      estimatedWaitMinutes,
      clinicName:
        session?.clinic?.name ||
        session?.branch?.clinic?.name ||
        ticket.queueSession?.clinic?.name ||
        'Clinique',
      branchName: session?.branch?.address || session?.branch?.wilaya || '',
      branchPhone: session?.branch?.phoneNumber || '',
      doctorName: session?.doctor?.user
        ? `${session.doctor.user.lastName || ''} ${session.doctor.user.firstName || ''}`.trim()
        : null,
      // Center queue (radiology): exam type the patient goes to next.
      destinationModality:
        (session as any)?.ownerType === 'DEPARTMENT'
          ? await this.queueRepo.nextModalityOfTicket(ticket.id)
          : null,
    };
  }

  // ==================== Estimation ====================

  private calculateEstimatedWait(
    avgServiceMinutes: number,
    position: number,
  ): number {
    const avgTime = avgServiceMinutes > 0 ? avgServiceMinutes : 15;
    return Math.round(avgTime * position);
  }

  // ==================== Helpers ====================

  private async getSessionOrFail(
    sessionId: string,
  ): Promise<QueueSessionEntity> {
    const session = await this.queueRepo.getSession(sessionId);
    if (!session) throw new NotFoundException('Queue session not found');
    return session;
  }

  private async getTicketOrFail(ticketId: string): Promise<QueueTicketEntity> {
    const ticket = await this.queueRepo.getTicket(ticketId);
    if (!ticket) throw new NotFoundException('Queue ticket not found');
    return ticket;
  }

  // ==================== Schedule Management ====================

  async getSchedule(doctorId: string, branchId: string) {
    const schedule = await this.queueRepo.getSchedule(doctorId, branchId);
    return (
      schedule || {
        morningOpenTime: null,
        morningCloseTime: null,
        afternoonOpenTime: null,
        afternoonCloseTime: null,
      }
    );
  }

  async upsertSchedule(
    doctorId: string,
    branchId: string,
    data: {
      morningOpenTime?: string | null;
      morningCloseTime?: string | null;
      afternoonOpenTime?: string | null;
      afternoonCloseTime?: string | null;
    },
  ) {
    return this.queueRepo.upsertSchedule(doctorId, branchId, data);
  }
  @OnEvent('visit.completed')
  async handleVisitCompleted(payload: { visit: any; clinicId: string }) {
    try {
      const { patientId, doctorId, branchId } = payload.visit;
      if (!patientId || !doctorId || !branchId) return;

      const todayStr = new Date().toISOString().split('T')[0];
      const session = await this.queueRepo.findSessionByDoctorBranchDate(
        doctorId,
        branchId,
        todayStr,
      );
      if (!session || session.status !== queue_session_status.OPEN) return;

      const activeTickets = await this.queueRepo.getActiveTickets(session.id, [
        queue_ticket_status.IN_PROGRESS,
      ]);
      const matchingTicket = activeTickets.find(
        (t) => t.patientId === patientId || t.userId === patientId,
      );

      if (matchingTicket) {
        await this.completeService(matchingTicket.id);
        this.logger.log(
          `Auto-completed ticket ${matchingTicket.ticketDisplay} due to visit completion`,
        );
      }
    } catch (err) {
      this.logger.error(
        `Error auto-completing ticket for visit: ${err.message}`,
        err.stack,
      );
    }
  }
}
