import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  Between,
  In,
  LessThan,
  LessThanOrEqual,
  MoreThanOrEqual,
  Not,
  Repository,
} from 'typeorm';
import { IsNull } from 'typeorm';
import { QueueSessionEntity } from './entity/queue_session.entity';
import { QueueTicketEntity } from './entity/queue_ticket.entity';
import { QueuePriorityCategoryEntity } from './entity/queue_priority_category.entity';
import { BranchQueueEntity } from './entity/branch_queue.entity';
import { DoctorQueueScheduleEntity } from './entity/doctor_queue_schedule.entity';
import {
  queue_session_status,
  queue_ticket_status,
} from 'src/common/enum/all.enum';
import { algeriaNow } from 'src/clinic_branch/scheduling-mode';

@Injectable()
export class QueueRepository {
  constructor(
    @InjectRepository(QueueSessionEntity)
    private readonly sessionRepo: Repository<QueueSessionEntity>,
    @InjectRepository(QueueTicketEntity)
    private readonly ticketRepo: Repository<QueueTicketEntity>,
    @InjectRepository(QueuePriorityCategoryEntity)
    private readonly priorityRepo: Repository<QueuePriorityCategoryEntity>,
    @InjectRepository(BranchQueueEntity)
    private readonly branchQueueRepo: Repository<BranchQueueEntity>,
    @InjectRepository(DoctorQueueScheduleEntity)
    private readonly scheduleRepo: Repository<DoctorQueueScheduleEntity>,
  ) {}

  // =============== Session Methods ===============

  /**
   * The center-owned queue of a day (owner_type DEPARTMENT, no doctor).
   * Unique per center and day; a concurrent creation falls back to the row
   * the other request inserted.
   */
  async findOrCreateDepartmentSession(
    clinicId: string,
    branchId: string,
    date: string,
    openedBy?: string,
  ): Promise<QueueSessionEntity> {
    const where = { clinicId, date, ownerType: 'DEPARTMENT', doctorId: IsNull() } as any;
    let session = await this.sessionRepo.findOne({ where });
    if (!session) {
      try {
        session = (await this.sessionRepo.save(
          this.sessionRepo.create({
            ownerType: 'DEPARTMENT',
            doctorId: null,
            branchId,
            clinicId,
            date,
            status: queue_session_status.OPEN,
            openedAt: new Date(),
            openedBy,
          } as any),
        )) as unknown as QueueSessionEntity;
      } catch (e: any) {
        session = await this.sessionRepo.findOne({ where });
        if (!session) throw e;
      }
    }
    return session;
  }

  /**
   * Shared queue of a branch for a day (owner_type BRANCH, no doctor): used
   * when the branch runs one queue for all its doctors. Unique per branch and
   * day (uq_queue_session_branch_shared); a concurrent creation falls back to
   * the row the other request inserted.
   */
  async findOrCreateBranchSession(
    clinicId: string,
    branchId: string,
    date: string,
    openedBy?: string,
    initialStatus: queue_session_status = queue_session_status.OPEN,
  ): Promise<QueueSessionEntity> {
    const where = { branchId, date, ownerType: 'BRANCH', doctorId: IsNull() } as any;
    let session = await this.sessionRepo.findOne({ where });
    if (!session) {
      try {
        session = (await this.sessionRepo.save(
          this.sessionRepo.create({
            ownerType: 'BRANCH',
            doctorId: null,
            branchId,
            clinicId,
            date,
            status: initialStatus,
            // not opened yet when created outside the branch hours
            openedAt: initialStatus === queue_session_status.OPEN ? new Date() : null,
            openedBy: initialStatus === queue_session_status.OPEN ? openedBy : null,
          } as any),
        )) as unknown as QueueSessionEntity;
      } catch (e: any) {
        session = await this.sessionRepo.findOne({ where });
        if (!session) throw e;
      }
    }
    return session;
  }

  /** The shared session of a branch for a day, if it exists (never creates one). */
  findSharedSessionOfDay(branchId: string, date: string): Promise<QueueSessionEntity | null> {
    return this.sessionRepo.findOne({ where: { branchId, date, ownerType: 'BRANCH', doctorId: IsNull() } as any });
  }

  /** Center queue: modality of the ticket's next checked-in exam (radiology). */
  async nextModalityOfTicket(ticketId: string): Promise<string | null> {
    const rows = await this.ticketRepo.query(
      `SELECT d.modality::text AS modality
       FROM ancillary_order o JOIN radiology_order_detail d ON d.order_id = o.id
       WHERE o.queue_ticket_id = $1 AND o.status IN ('RECEIVED','IN_PROGRESS')
       ORDER BY (o.status = 'IN_PROGRESS') DESC, o.checked_in_at ASC NULLS LAST
       LIMIT 1`,
      [ticketId],
    );
    return rows?.[0]?.modality ?? null;
  }

  async findOrCreateSession(
    doctorId: string,
    branchId: string,
    clinicId: string,
    date: string,
    openedBy?: string,
    initialStatus: queue_session_status = queue_session_status.OPEN,
  ): Promise<QueueSessionEntity> {
    let session = await this.sessionRepo.findOne({
      where: { doctorId, branchId, date },
    });
    if (!session) {
      const open = initialStatus === queue_session_status.OPEN;
      session = this.sessionRepo.create({
        doctorId,
        branchId,
        clinicId,
        date,
        status: initialStatus,
        // not opened yet when created outside opening hours (tickets allowed, no calls)
        openedAt: open ? new Date() : null,
        openedBy: open ? openedBy : null,
      } as any) as unknown as QueueSessionEntity;
      session = await this.sessionRepo.save(session);
    }
    return session;
  }

  async findSessionByDoctorBranchDate(
    doctorId: string,
    branchId: string,
    date: string,
  ): Promise<QueueSessionEntity | null> {
    return this.sessionRepo.findOne({
      where: { doctorId, branchId, date },
    });
  }

  async getSession(sessionId: string): Promise<QueueSessionEntity> {
    return this.sessionRepo.findOne({
      where: { id: sessionId },
      relations: ['doctor', 'branch', 'clinic', 'doctor.user'],
    });
  }

  async getSessionWithTickets(sessionId: string): Promise<QueueSessionEntity> {
    return this.sessionRepo.findOne({
      where: { id: sessionId },
      relations: ['tickets', 'tickets.assignedDoctor', 'tickets.assignedDoctor.user', 'doctor', 'branch', 'clinic', 'doctor.user'],
      order: {},
    });
  }

  async updateSession(
    sessionId: string,
    data: Partial<QueueSessionEntity>,
  ): Promise<QueueSessionEntity> {
    await this.sessionRepo.update(sessionId, data);
    return this.getSession(sessionId);
  }

  async findSessions(filters: {
    branchId?: string;
    doctorId?: string;
    date?: string;
    status?: queue_session_status;
  }): Promise<QueueSessionEntity[]> {
    const where: any = {};
    if (filters.branchId) where.branchId = filters.branchId;
    if (filters.doctorId) where.doctorId = filters.doctorId;
    if (filters.date) where.date = filters.date;
    if (filters.status) where.status = filters.status;
    return this.sessionRepo.find({
      where,
      relations: ['doctor', 'branch', 'doctor.user'],
      order: { date: 'DESC', openedAt: 'DESC' },
    });
  }

  async findOpenSessionsForDate(date: string): Promise<QueueSessionEntity[]> {
    return this.sessionRepo.find({
      where: { date, status: queue_session_status.OPEN },
    });
  }

  async findPastActiveSessions(
    beforeDate: string,
  ): Promise<QueueSessionEntity[]> {
    return this.sessionRepo.find({
      where: [
        {
          status: queue_session_status.OPEN,
          date: LessThan(beforeDate),
        },
        {
          status: queue_session_status.PAUSED,
          date: LessThan(beforeDate),
        },
      ],
    });
  }

  // =============== Ticket Methods ===============

  async getNextTicketNumber(sessionId: string): Promise<number> {
    // Use a transaction with row-level lock to prevent race conditions
    return this.sessionRepo.manager.transaction(async (manager) => {
      const result = await manager
        .createQueryBuilder(QueueSessionEntity, 'session')
        .setLock('pessimistic_write')
        .where('session.id = :sessionId', { sessionId })
        .getOne();

      if (!result) throw new Error('Session not found');

      const nextNumber = result.currentTicketNumber + 1;
      await manager.update(QueueSessionEntity, sessionId, {
        currentTicketNumber: nextNumber,
      });

      return nextNumber;
    });
  }

  async createTicket(
    data: Partial<QueueTicketEntity>,
  ): Promise<QueueTicketEntity> {
    const ticket = this.ticketRepo.create(data);
    return this.ticketRepo.save(ticket);
  }

  async getTicket(ticketId: string): Promise<QueueTicketEntity> {
    return this.ticketRepo.findOne({
      where: { id: ticketId },
      relations: [
        'queueSession',
        'queueSession.doctor',
        'queueSession.doctor.user',
        'queueSession.branch',
        'patient',
        'user',
        'priorityCategory',
      ],
    });
  }

  async updateTicket(
    ticketId: string,
    data: Partial<QueueTicketEntity>,
  ): Promise<QueueTicketEntity> {
    await this.ticketRepo.update(ticketId, data);
    return this.getTicket(ticketId);
  }

  async findNextInQueue(sessionId: string): Promise<QueueTicketEntity | null> {
    return this.ticketRepo.findOne({
      where: {
        queueSessionId: sessionId,
        status: queue_ticket_status.WAITING,
        hasArrived: true,
      },
      order: {
        priorityScore: 'ASC',
        joinedAt: 'ASC',
      },
      relations: ['patient', 'user', 'priorityCategory'],
    });
  }

  async getQueuePosition(ticketId: string): Promise<number> {
    const ticket = await this.ticketRepo.findOne({
      where: { id: ticketId },
    });
    if (!ticket) return -1;

    const count = await this.ticketRepo.count({
      where: [
        {
          queueSessionId: ticket.queueSessionId,
          status: queue_ticket_status.WAITING,
          hasArrived: true,
          priorityScore: LessThan(ticket.priorityScore),
        },
        {
          queueSessionId: ticket.queueSessionId,
          status: queue_ticket_status.WAITING,
          hasArrived: true,
          priorityScore: ticket.priorityScore,
          joinedAt: LessThan(ticket.joinedAt),
        },
      ],
    });

    return count + 1;
  }

  async getActiveTickets(
    sessionId: string,
    statuses?: queue_ticket_status[],
  ): Promise<QueueTicketEntity[]> {
    const where: any = { queueSessionId: sessionId };
    if (statuses && statuses.length > 0) {
      where.status = In(statuses);
    }
    return this.ticketRepo.find({
      where,
      order: { priorityScore: 'ASC', joinedAt: 'ASC' },
      relations: ['patient', 'user', 'priorityCategory'],
    });
  }

  async getWaitingTickets(sessionId: string): Promise<QueueTicketEntity[]> {
    return this.getActiveTickets(sessionId, [queue_ticket_status.WAITING]);
  }

  async getTicketsBySession(
    sessionId: string,
    statuses?: queue_ticket_status[],
  ): Promise<QueueTicketEntity[]> {
    const where: any = { queueSessionId: sessionId };
    if (statuses && statuses.length > 0) {
      where.status = In(statuses);
    }
    return this.ticketRepo.find({
      where,
      relations: ['user', 'patient'],
    });
  }

  async getActiveTicketByPatient(
    patientId: string,
    date?: string,
  ): Promise<QueueTicketEntity[]> {
    const qb = this.ticketRepo
      .createQueryBuilder('ticket')
      .leftJoinAndSelect('ticket.queueSession', 'session')
      .leftJoinAndSelect('session.doctor', 'doctor')
      .leftJoinAndSelect('doctor.user', 'user')
      .leftJoinAndSelect('session.branch', 'branch')
      .where('ticket.patientId = :patientId', { patientId })
      .andWhere('ticket.status IN (:...statuses)', {
        statuses: [
          queue_ticket_status.WAITING,
          queue_ticket_status.CALLED,
          queue_ticket_status.IN_PROGRESS,
          queue_ticket_status.ON_HOLD,
        ],
      })
      // a ticket left open on a past day is not "my current ticket" (today or a later day only)
      .andWhere('session.date >= :today', { today: algeriaNow().date });

    if (date) {
      qb.andWhere('session.date = :date', { date });
    }

    return qb.getMany();
  }

  async getActiveTicketByUser(userId: string): Promise<QueueTicketEntity[]> {
    return this.ticketRepo
      .createQueryBuilder('ticket')
      .leftJoinAndSelect('ticket.queueSession', 'session')
      .leftJoinAndSelect('session.doctor', 'doctor')
      .leftJoinAndSelect('doctor.user', 'user')
      .leftJoinAndSelect('session.branch', 'branch')
      .leftJoinAndSelect('session.clinic', 'clinic')
      .where('ticket.userId = :userId', { userId })
      .andWhere('ticket.status IN (:...statuses)', {
        statuses: [
          queue_ticket_status.WAITING,
          queue_ticket_status.CALLED,
          queue_ticket_status.IN_PROGRESS,
          queue_ticket_status.ON_HOLD,
        ],
      })
      .andWhere('session.date >= :today', { today: algeriaNow().date })
      .orderBy('session.date', 'ASC')
      .getMany();
  }

  async hasActiveDayTicket(
    queueSessionId: string,
    identifier: { userId?: string; patientId?: string },
  ): Promise<boolean> {
    if (!identifier.userId && !identifier.patientId) return false;

    const where: any = {
      queueSessionId,
      status: Not(
        In([queue_ticket_status.CANCELLED, queue_ticket_status.NO_SHOW]),
      ),
    };

    if (identifier.userId) {
      where.userId = identifier.userId;
    } else if (identifier.patientId) {
      where.patientId = identifier.patientId;
    }

    const count = await this.ticketRepo.count({ where });
    return count > 0;
  }

  async getTicketHistoryByUser(userId: string, byPatient = false): Promise<QueueTicketEntity[]> {
    return this.ticketRepo
      .createQueryBuilder('ticket')
      .leftJoinAndSelect('ticket.queueSession', 'session')
      .leftJoinAndSelect('session.doctor', 'doctor')
      .leftJoinAndSelect('doctor.user', 'user')
      .leftJoinAndSelect('session.branch', 'branch')
      .leftJoinAndSelect('session.clinic', 'clinic')
      .where(byPatient ? 'ticket.patientId = :userId' : 'ticket.userId = :userId', { userId })
      .andWhere('ticket.status IN (:...statuses)', {
        statuses: [
          queue_ticket_status.COMPLETED,
          queue_ticket_status.CANCELLED,
          queue_ticket_status.NO_SHOW,
        ],
      })
      .orderBy('ticket.createdAt', 'DESC')
      .getMany();
  }

  async recalculatePositions(sessionId: string): Promise<void> {
    const tickets = await this.ticketRepo.find({
      where: {
        queueSessionId: sessionId,
        status: queue_ticket_status.WAITING,
        hasArrived: true,
      },
      order: { priorityScore: 'ASC', joinedAt: 'ASC' },
    });

    for (let i = 0; i < tickets.length; i++) {
      await this.ticketRepo.update(tickets[i].id, {
        positionInQueue: i + 1,
      });
    }
  }

  async bulkExpireNoShows(
    sessionId: string,
    thresholdMinutes: number,
  ): Promise<number> {
    const threshold = new Date(Date.now() - thresholdMinutes * 60 * 1000);

    const result = await this.ticketRepo.update(
      {
        queueSessionId: sessionId,
        status: queue_ticket_status.CALLED,
        calledAt: LessThanOrEqual(threshold),
      },
      {
        status: queue_ticket_status.NO_SHOW,
      },
    );

    return result.affected || 0;
  }

  // =============== Daily Stats ===============

  async getDailyStats(sessionId: string) {
    const session = await this.sessionRepo.findOne({
      where: { id: sessionId },
    });
    if (!session) return null;

    const totalTickets = await this.ticketRepo.count({
      where: { queueSessionId: sessionId },
    });

    const statusCounts = await this.ticketRepo
      .createQueryBuilder('ticket')
      .select('ticket.status', 'status')
      .addSelect('COUNT(*)', 'count')
      .where('ticket.queueSessionId = :sessionId', { sessionId })
      .groupBy('ticket.status')
      .getRawMany();

    const avgWait = await this.ticketRepo
      .createQueryBuilder('ticket')
      .select(
        'AVG(EXTRACT(EPOCH FROM (ticket.calledAt - ticket.joinedAt)) / 60)',
        'avgWaitMinutes',
      )
      .where('ticket.queueSessionId = :sessionId', { sessionId })
      .andWhere('ticket.calledAt IS NOT NULL')
      .getRawOne();

    const avgService = await this.ticketRepo
      .createQueryBuilder('ticket')
      .select(
        'AVG(EXTRACT(EPOCH FROM (ticket.serviceEndAt - ticket.serviceStartAt)) / 60)',
        'avgServiceMinutes',
      )
      .where('ticket.queueSessionId = :sessionId', { sessionId })
      .andWhere('ticket.serviceEndAt IS NOT NULL')
      .andWhere('ticket.serviceStartAt IS NOT NULL')
      .getRawOne();

    // Peak hour analysis
    const peakHour = await this.ticketRepo
      .createQueryBuilder('ticket')
      .select('EXTRACT(HOUR FROM ticket.joinedAt)', 'hour')
      .addSelect('COUNT(*)', 'count')
      .where('ticket.queueSessionId = :sessionId', { sessionId })
      .groupBy('EXTRACT(HOUR FROM ticket.joinedAt)')
      .orderBy('count', 'DESC')
      .limit(1)
      .getRawOne();

    return {
      sessionId,
      date: session.date,
      totalTickets,
      statusCounts: statusCounts.reduce(
        (acc, item) => ({ ...acc, [item.status]: parseInt(item.count) }),
        {},
      ),
      totalServed: session.totalServed,
      totalNoShow: session.totalNoShow,
      totalSkipped: session.totalSkipped,
      avgWaitMinutes: parseFloat(avgWait?.avgWaitMinutes) || 0,
      avgServiceMinutes: parseFloat(avgService?.avgServiceMinutes) || 0,
      avgServiceTimeMinutes: session.avgServiceTimeMinutes,
      peakHour: peakHour ? parseInt(peakHour.hour) : null,
    };
  }

  // =============== Analytics ===============

  async getAnalytics(filters: {
    branchId?: string;
    doctorId?: string;
    dateFrom: string;
    dateTo: string;
    groupBy?: 'day' | 'week' | 'month';
  }) {
    const qb = this.sessionRepo
      .createQueryBuilder('session')
      .where('session.date BETWEEN :dateFrom AND :dateTo', {
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
      });

    if (filters.branchId) {
      qb.andWhere('session.branchId = :branchId', {
        branchId: filters.branchId,
      });
    }
    if (filters.doctorId) {
      qb.andWhere('session.doctorId = :doctorId', {
        doctorId: filters.doctorId,
      });
    }

    let groupExpr: string;
    switch (filters.groupBy) {
      case 'week':
        groupExpr = "TO_CHAR(session.date, 'IYYY-IW')";
        break;
      case 'month':
        groupExpr = "TO_CHAR(session.date, 'YYYY-MM')";
        break;
      default:
        groupExpr = 'session.date';
    }

    const results = await qb
      .select(groupExpr, 'period')
      .addSelect('SUM(session.totalServed)', 'totalServed')
      .addSelect('SUM(session.totalNoShow)', 'totalNoShow')
      .addSelect('SUM(session.totalSkipped)', 'totalSkipped')
      .addSelect('AVG(session.avgServiceTimeMinutes)', 'avgServiceTime')
      .addSelect('COUNT(*)', 'sessionCount')
      .groupBy(groupExpr)
      .orderBy(groupExpr, 'ASC')
      .getRawMany();

    return results;
  }

  async getWaitTimeTrends(filters: {
    branchId?: string;
    dateFrom: string;
    dateTo: string;
    groupBy?: 'day' | 'week' | 'month';
  }) {
    const qb = this.ticketRepo
      .createQueryBuilder('ticket')
      .leftJoin('ticket.queueSession', 'session')
      .where('session.date BETWEEN :dateFrom AND :dateTo', {
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
      })
      .andWhere('ticket.calledAt IS NOT NULL');

    if (filters.branchId) {
      qb.andWhere('session.branchId = :branchId', {
        branchId: filters.branchId,
      });
    }

    let groupExpr: string;
    switch (filters.groupBy) {
      case 'week':
        groupExpr = "TO_CHAR(session.date, 'IYYY-IW')";
        break;
      case 'month':
        groupExpr = "TO_CHAR(session.date, 'YYYY-MM')";
        break;
      default:
        groupExpr = 'session.date';
    }

    return qb
      .select(groupExpr, 'period')
      .addSelect(
        'AVG(EXTRACT(EPOCH FROM (ticket.calledAt - ticket.joinedAt)) / 60)',
        'avgWaitMinutes',
      )
      .addSelect('COUNT(*)', 'ticketCount')
      .groupBy(groupExpr)
      .orderBy(groupExpr, 'ASC')
      .getRawMany();
  }

  async getPeakHoursAnalysis(filters: {
    branchId: string;
    dateFrom: string;
    dateTo: string;
  }) {
    return this.ticketRepo
      .createQueryBuilder('ticket')
      .leftJoin('ticket.queueSession', 'session')
      .where('session.branchId = :branchId', { branchId: filters.branchId })
      .andWhere('session.date BETWEEN :dateFrom AND :dateTo', {
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
      })
      .select('EXTRACT(HOUR FROM ticket.joinedAt)', 'hour')
      .addSelect('COUNT(*)', 'count')
      .addSelect(
        'AVG(EXTRACT(EPOCH FROM (ticket.calledAt - ticket.joinedAt)) / 60)',
        'avgWaitMinutes',
      )
      .groupBy('EXTRACT(HOUR FROM ticket.joinedAt)')
      .orderBy('hour', 'ASC')
      .getRawMany();
  }

  // =============== Display data ===============

  async getDisplayData(branchId: string, doctorId?: string) {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const today = `${year}-${month}-${day}`;

    const where: any = {
      branchId,
      date: today,
      status: In([queue_session_status.OPEN, queue_session_status.PAUSED]),
    };
    if (doctorId) where.doctorId = doctorId;

    const sessions = await this.sessionRepo.find({
      where,
      relations: ['doctor', 'doctor.user', 'clinic'],
    });

    const displayData = [];

    for (const session of sessions) {
      const currentTicket = await this.ticketRepo.findOne({
        where: {
          queueSessionId: session.id,
          status: In([
            queue_ticket_status.CALLED,
            queue_ticket_status.IN_PROGRESS,
          ]),
        },
        order: { calledAt: 'DESC' },
      });

      // Last 3 called/completed tickets (served before current)
      const lastCalledTickets = await this.ticketRepo.find({
        where: {
          queueSessionId: session.id,
          status: In([
            queue_ticket_status.COMPLETED,
            queue_ticket_status.NO_SHOW,
            queue_ticket_status.SKIPPED,
          ]),
        },
        order: { calledAt: 'DESC' },
        take: 3,
      });

      const waitingTickets = await this.ticketRepo.find({
        where: {
          queueSessionId: session.id,
          status: queue_ticket_status.WAITING,
          hasArrived: true,
        },
        order: { priorityScore: 'ASC', joinedAt: 'ASC' },
        take: 2,
      });

      const waitingCount = await this.ticketRepo.count({
        where: {
          queueSessionId: session.id,
          status: queue_ticket_status.WAITING,
        },
      });

      // Everyone called right now (a shared queue serves several doctors at once).
      const serving = await this.ticketRepo.find({
        where: {
          queueSessionId: session.id,
          status: In([queue_ticket_status.CALLED, queue_ticket_status.IN_PROGRESS]),
        },
        order: { calledAt: 'DESC' },
        take: 8,
      });
      const nowServing = [];
      for (const t of serving) {
        nowServing.push({
          ticketDisplay: t.ticketDisplay,
          status: t.status,
          calledAt: t.calledAt,
          doctorName: await this.assignedDoctorName(t.assignedDoctorId),
        });
      }

      displayData.push({
        sessionId: session.id,
        facilityName: (session as any).clinic?.name ?? null,
        nowServing,
        // Center queue (radiology): the destination is in each ticket number (e.g. N-007-SCAN).
        doctorName: session.doctor?.user
          ? `Dr. ${session.doctor.user.firstName || ''} ${session.doctor.user.lastName || ''}`.trim()
          : (session as any).ownerType === 'DEPARTMENT'
            ? (session as any).clinic?.name || 'Imagerie'
            : (session as any).ownerType === 'BRANCH'
              ? null
              : 'Unknown',
        /** DOCTOR (one queue per doctor), BRANCH (shared queue of the branch), DEPARTMENT (center) */
        ownerType: (session as any).ownerType || 'DOCTOR',
        doctorId: session.doctorId ?? null,
        status: session.status,
        currentTicket: currentTicket
          ? {
              ticketDisplay: currentTicket.ticketDisplay,
              patientName: currentTicket.patientName,
              status: currentTicket.status,
              calledAt: currentTicket.calledAt,
              // Shared queue: which doctor called this patient.
              doctorName: await this.assignedDoctorName(currentTicket.assignedDoctorId),
            }
          : null,
        lastCalledTickets: lastCalledTickets.map((t) => ({
          ticketDisplay: t.ticketDisplay,
          status: t.status,
        })),
        nextTickets: waitingTickets.map((t) => ({
          ticketDisplay: t.ticketDisplay,
          positionInQueue: t.positionInQueue,
        })),
        waitingCount,
        avgServiceTime: session.avgServiceTimeMinutes,
      });
    }

    return displayData;
  }

  private async assignedDoctorName(doctorId?: string | null): Promise<string | null> {
    if (!doctorId) return null;
    const rows = await this.ticketRepo.query(
      'SELECT u."firstName" AS fn, u."lastName" AS ln FROM doctor d JOIN "user" u ON u.id = d.user_id WHERE d.id = $1',
      [doctorId],
    );
    return rows?.[0] ? `Dr. ${rows[0].fn || ''} ${rows[0].ln || ''}`.trim() : null;
  }

  // =============== Priority Categories ===============

  async findPriorityCategories(clinicId: string) {
    return this.priorityRepo.find({
      where: { clinicId, isActive: true },
      order: { priorityScore: 'ASC' },
    });
  }

  async findPriorityCategory(id: string) {
    return this.priorityRepo.findOne({ where: { id } });
  }

  async findPriorityCategoryByClinicAndCode(
    clinicId: string,
    code: string,
  ): Promise<QueuePriorityCategoryEntity | null> {
    return this.priorityRepo.findOne({ where: { clinicId, code } });
  }

  async countTicketsByPriorityCategory(
    priorityCategoryId: string,
  ): Promise<number> {
    return this.ticketRepo.count({ where: { priorityCategoryId } });
  }

  async findDefaultPriorityCategory(
    clinicId: string,
  ): Promise<QueuePriorityCategoryEntity | null> {
    return this.priorityRepo.findOne({
      where: { clinicId, isDefault: true, isActive: true },
    });
  }

  async createPriorityCategory(
    data: Partial<QueuePriorityCategoryEntity>,
  ): Promise<QueuePriorityCategoryEntity> {
    const category = this.priorityRepo.create(data);
    return this.priorityRepo.save(category);
  }

  async updatePriorityCategory(
    id: string,
    data: Partial<QueuePriorityCategoryEntity>,
  ) {
    await this.priorityRepo.update(id, data);
    return this.findPriorityCategory(id);
  }

  async deletePriorityCategory(id: string) {
    return this.priorityRepo.delete(id);
  }

  // =============== Branch Queue ===============

  async findOrCreateBranchQueue(
    branchId: string,
    clinicId: string,
    date: string,
  ): Promise<BranchQueueEntity> {
    let bq = await this.branchQueueRepo.findOne({
      where: { branchId, date },
    });
    if (!bq) {
      bq = this.branchQueueRepo.create({
        branchId,
        clinicId,
        date,
        status: queue_session_status.OPEN,
      });
      bq = await this.branchQueueRepo.save(bq);
    }
    return bq;
  }

  async getDoctorSessionsForBranch(
    branchId: string,
    date: string,
  ): Promise<QueueSessionEntity[]> {
    return this.sessionRepo.find({
      where: {
        branchId,
        date,
        status: In([queue_session_status.OPEN, queue_session_status.PAUSED]),
      },
      relations: ['tickets'],
    });
  }

  async countActiveTicketsForSession(sessionId: string): Promise<number> {
    return this.ticketRepo.count({
      where: {
        queueSessionId: sessionId,
        status: In([
          queue_ticket_status.WAITING,
          queue_ticket_status.CALLED,
          queue_ticket_status.IN_PROGRESS,
        ]),
      },
    });
  }

  // =============== Expired Called Tickets ===============

  async findExpiredCalledTickets(
    thresholdMinutes: number,
  ): Promise<QueueTicketEntity[]> {
    const threshold = new Date(Date.now() - thresholdMinutes * 60 * 1000);
    return this.ticketRepo.find({
      where: {
        status: queue_ticket_status.CALLED,
        calledAt: LessThanOrEqual(threshold),
      },
      relations: ['queueSession'],
    });
  }

  // =============== Schedule Methods ===============

  async getSchedule(
    doctorId: string,
    branchId: string,
  ): Promise<DoctorQueueScheduleEntity | null> {
    return this.scheduleRepo.findOne({ where: { doctorId, branchId } });
  }

  async upsertSchedule(
    doctorId: string,
    branchId: string,
    data: Partial<DoctorQueueScheduleEntity>,
  ): Promise<DoctorQueueScheduleEntity> {
    let schedule = await this.scheduleRepo.findOne({
      where: { doctorId, branchId },
    });
    if (schedule) {
      Object.assign(schedule, data);
    } else {
      schedule = this.scheduleRepo.create({ doctorId, branchId, ...data });
    }
    return this.scheduleRepo.save(schedule);
  }

  async findAllSchedulesWithTimes(): Promise<DoctorQueueScheduleEntity[]> {
    return this.scheduleRepo
      .createQueryBuilder('s')
      .where(
        's.morningOpenTime IS NOT NULL OR s.morningCloseTime IS NOT NULL OR s.afternoonOpenTime IS NOT NULL OR s.afternoonCloseTime IS NOT NULL',
      )
      .getMany();
  }
}
