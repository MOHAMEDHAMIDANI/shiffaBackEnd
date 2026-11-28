import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { QueueTicketEntity } from 'src/clinic_queue/entity/queue_ticket.entity';
import { AppointmentService } from 'src/appointment/appointment.service';
import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { ClinicQueueService } from 'src/clinic_queue/clinic_queue.service';

/** What is closing: a doctor (leave) or a facility / branch / hospital service. */
export type ClosureScope =
  | { kind: 'DOCTOR'; doctorId: string; branchIds: string[] | null; from: string; to: string }
  | { kind: 'FACILITY'; clinicId: string; branchId?: string | null; serviceId?: string | null; from: string; to: string };

export interface ClosureImpact {
  appointments: Array<{ id: string; date: string; time: string | null; doctorName: string | null; patientName: string | null }>;
  tickets: Array<{ id: string; date: string; ticket: string | null; patientName: string | null }>;
  /** shared-queue tickets only given to this doctor: released, not cancelled */
  releasedTickets: number;
}

/** Appointment states a patient still expects to happen. */
const ACTIVE_APPOINTMENTS = ['PENDING', 'CONFIRMED', 'BOOKED', 'PAID', 'UNPAID', 'PAID_PARTIALLY', 'UNPAID_PARTIALLY'];
const ACTIVE_TICKETS = ['WAITING', 'ON_HOLD'];

/**
 * What a leave / closure does to patients who already booked: preview it
 * (the owner sees the list before confirming), then apply it through the
 * real cancel paths — the slot is freed and the patient is notified.
 */
@Injectable()
export class ClosureImpactService {
  private readonly logger = new Logger(ClosureImpactService.name);

  constructor(
    private readonly dataSource: DataSource,
    @Inject(forwardRef(() => AppointmentService))
    private readonly appointments: AppointmentService,
    @Inject(forwardRef(() => ClinicQueueService))
    private readonly queue: ClinicQueueService,
  ) {}

  /** Facilities closed by a facility closure: the facility and (whole or same-branch) internal facilities. */
  private async facilityIds(clinicId: string, branchId?: string | null): Promise<string[]> {
    const rows = await this.dataSource.query(
      `SELECT id FROM clinic WHERE id = $1
        UNION SELECT id FROM clinic WHERE parent_clinic_id = $1 AND ($2::uuid IS NULL OR parent_branch_id = $2)`,
      [clinicId, branchId ?? null],
    );
    return rows.map((r: any) => r.id);
  }

  async preview(scope: ClosureScope): Promise<ClosureImpact> {
    const { appointments, tickets, released } = await this.find(scope);
    return {
      appointments: appointments.map((a) => ({
        id: a.id,
        date: a.date,
        time: a.time,
        doctorName: a.doctorName,
        patientName: a.patientName,
      })),
      tickets: tickets.map((t) => ({ id: t.id, date: t.date, ticket: t.ticket, patientName: t.patientName })),
      releasedTickets: released.length,
    };
  }

  /** Cancels (and notifies) everything the closure affects. Returns the counts. */
  async apply(scope: ClosureScope, reason: string) {
    const { appointments, tickets, released } = await this.find(scope);
    let cancelled = 0;
    for (const a of appointments) {
      try {
        const entity = await this.dataSource.getRepository(AppointmentEntity).findOne({ where: { id: a.id } });
        if (!entity) continue;
        await this.appointments.cancelAndNotify(entity, reason, 'SYSTEM');
        cancelled++;
      } catch (e: any) {
        this.logger.warn(`Could not cancel appointment ${a.id}: ${e.message}`);
      }
    }
    let ticketsCancelled = 0;
    for (const t of tickets) {
      try {
        await this.queue.cancelTicket(t.id);
        ticketsCancelled++;
      } catch (e: any) {
        this.logger.warn(`Could not cancel ticket ${t.id}: ${e.message}`);
      }
    }
    if (released.length) {
      await this.dataSource.query(
        `UPDATE queue_ticket SET assigned_doctor_id = NULL WHERE id = ANY($1) AND status IN ('WAITING', 'ON_HOLD')`,
        [released],
      );
    }
    return { appointments: cancelled, tickets: ticketsCancelled, releasedTickets: released.length };
  }

  private async find(scope: ClosureScope) {
    let apptWhere: string;
    let ticketWhere: string;
    let releaseIds: string[] = [];
    const params: any[] = [scope.from, scope.to];

    if (scope.kind === 'DOCTOR') {
      params.push(scope.doctorId, scope.branchIds);
      apptWhere = `a.doctor_id = $3 AND ($4::uuid[] IS NULL OR COALESCE(s.branch_id, d.branch_id) = ANY($4))`;
      ticketWhere = `qs.doctor_id = $3 AND ($4::uuid[] IS NULL OR qs.branch_id = ANY($4))`;
      // Shared / service queues: tickets only promised to this doctor go back to the pool.
      const rel = await this.dataSource.query(
        `SELECT t.id FROM queue_ticket t JOIN queue_session qs ON qs.id = t.queue_session_id
          WHERE qs.doctor_id IS NULL AND t.assigned_doctor_id = $3 AND t.status IN ('WAITING', 'ON_HOLD')
            AND qs.date BETWEEN $1::date AND $2::date
            AND ($4::uuid[] IS NULL OR qs.branch_id = ANY($4))`,
        params,
      );
      releaseIds = rel.map((r: any) => r.id);
    } else if (scope.serviceId) {
      params.push(scope.serviceId);
      apptWhere = 'false'; // hospitals take no appointments
      ticketWhere = `qs.service_id = $3`;
    } else {
      const ids = await this.facilityIds(scope.clinicId, scope.branchId);
      params.push(ids);
      // with a branch: the branch itself + internal facilities placed in it (they have their own branches)
      if (scope.branchId) {
        params.push(scope.branchId);
        apptWhere = `(COALESCE(s.branch_id, d.branch_id) = $4
                      OR (COALESCE(s.clinic_id, d.clinic_id, a.clinic_id) = ANY($3)
                          AND COALESCE(s.clinic_id, d.clinic_id, a.clinic_id) <> $5))`;
        params.push(scope.clinicId);
        ticketWhere = `(qs.branch_id = $4 OR (qs.clinic_id = ANY($3) AND qs.clinic_id <> $5))`;
      } else {
        apptWhere = `COALESCE(s.clinic_id, d.clinic_id, a.clinic_id) = ANY($3)`;
        ticketWhere = `qs.clinic_id = ANY($3)`;
      }
    }

    const appointments: any[] =
      apptWhere === 'false'
        ? []
        : await this.dataSource.query(
            `SELECT a.id, to_char(d.date, 'YYYY-MM-DD') AS date, to_char(s."startTime", 'HH24:MI') AS time,
                    NULLIF(TRIM(CONCAT(du."firstName", ' ', du."lastName")), '') AS "doctorName",
                    NULLIF(TRIM(CONCAT(pu."firstName", ' ', pu."lastName")), '') AS "patientName"
               FROM appointment a
               JOIN appointment_slot s ON s.id = a.slot_id
               JOIN appointment_day d ON d.id = s.appointment_day_id
               LEFT JOIN doctor doc ON doc.id = a.doctor_id
               LEFT JOIN "user" du ON du.id = doc.user_id
               LEFT JOIN "user" pu ON pu.id = a.user_id
              WHERE d.date BETWEEN $1::date AND $2::date
                AND a.status = ANY(ARRAY[${ACTIVE_APPOINTMENTS.map((x) => `'${x}'`).join(',')}]::appointment_status_enum[])
                AND ${apptWhere}
              ORDER BY d.date, s."startTime"`,
            params,
          );

    const tickets: any[] = await this.dataSource.query(
      `SELECT t.id, to_char(qs.date, 'YYYY-MM-DD') AS date, t."ticketDisplay" AS ticket
         FROM queue_ticket t JOIN queue_session qs ON qs.id = t.queue_session_id
        WHERE qs.date BETWEEN $1::date AND $2::date
          AND t.status IN (${ACTIVE_TICKETS.map((x) => `'${x}'`).join(',')})
          AND ${ticketWhere}
        ORDER BY qs.date, t."joinedAt"`,
      params,
    );
    // Encrypted columns (guest / ticket names) are decrypted by the entity transformers.
    const guests = appointments.filter((a) => !a.patientName).map((a) => a.id);
    if (guests.length) {
      const rows = await this.dataSource
        .getRepository(AppointmentEntity)
        .find({ where: { id: In(guests) }, select: ['id', 'guestName'] as any });
      const byId = new Map(rows.map((r) => [r.id, r.guestName]));
      for (const a of appointments) if (!a.patientName) a.patientName = byId.get(a.id) ?? null;
    }
    if (tickets.length) {
      const rows = await this.dataSource
        .getRepository(QueueTicketEntity)
        .find({ where: { id: In(tickets.map((t) => t.id)) }, select: ['id', 'patientName'] as any });
      const byId = new Map(rows.map((r) => [r.id, r.patientName]));
      for (const t of tickets) t.patientName = byId.get(t.id) ?? null;
    }
    return { appointments, tickets, released: releaseIds };
  }
}
