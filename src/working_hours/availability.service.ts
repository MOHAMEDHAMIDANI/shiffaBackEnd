import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { algeriaNow } from 'src/clinic_branch/scheduling-mode';

/**
 * Why something cannot receive patients on a date. Checked in this order —
 * the first one that applies is returned.
 */
export type ClosureReason =
  | 'FACILITY_SUSPENDED' // clinic / branch / parent deactivated
  | 'FACILITY_CLOSED' // a closure (vacation, holiday…) of the facility, its branch or its parent
  | 'SERVICE_CLOSED' // a closure of one hospital service
  | 'DOCTOR_ON_LEAVE'; // an approved leave of the doctor at that branch

const PRIORITY: ClosureReason[] = ['FACILITY_SUSPENDED', 'FACILITY_CLOSED', 'SERVICE_CLOSED', 'DOCTOR_ON_LEAVE'];

/** What is being booked / sent to. Any subset; branch → its clinic, service → its clinic. */
export interface AvailabilityTarget {
  clinicId?: string | null;
  branchId?: string | null;
  serviceId?: string | null;
  doctorId?: string | null;
}

export interface ClosedRange {
  reason: ClosureReason;
  /** "YYYY-MM-DD", both included; null = open-ended (suspension) */
  start: string | null;
  end: string | null;
  /** closure reason code (VACATION, HOLIDAY…) or leave type, for the message */
  kind?: string | null;
  note?: string | null;
}

export interface ClosureAnswer {
  closed: boolean;
  reason?: ClosureReason;
  /** last closed day of this closure ("YYYY-MM-DD"); null = until further notice */
  until?: string | null;
  kind?: string | null;
  note?: string | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const day = (d: string | Date): string =>
  typeof d === 'string' && ISO.test(d) ? d : algeriaNow(new Date(d)).date;
const addDays = (d: string, n: number): string => {
  const [y, m, dd] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, dd + n));
  return t.toISOString().slice(0, 10);
};

/**
 * THE "is it open?" rule, on top of the weekly hours (WorkingHoursService):
 * suspension, date closures (facility / branch / parent / hospital service)
 * and approved doctor leave. Every flow that lets something reach a doctor or
 * a facility — appointments, tickets, orders, prescriptions, referrals — asks
 * here, so they all agree.
 */
@Injectable()
export class AvailabilityService {
  constructor(private readonly dataSource: DataSource) {}

  /** Clinic, branch, parent and parent branch behind a target. */
  private async scope(t: AvailabilityTarget) {
    let clinicId = t.clinicId ?? null;
    let branchId = t.branchId ?? null;
    if (t.serviceId) {
      const [s] = await this.dataSource.query(`SELECT clinic_id, branch_id FROM department WHERE id = $1`, [t.serviceId]);
      clinicId = clinicId ?? s?.clinic_id ?? null;
      branchId = branchId ?? s?.branch_id ?? null;
    }
    if (branchId) {
      const [b] = await this.dataSource.query(`SELECT clinic_id, "isActive" AS active FROM clinic_branch WHERE id = $1`, [branchId]);
      if (!b) {
        // a clinic id given where a branch id is expected (common in old callers)
        clinicId = clinicId ?? branchId;
        branchId = null;
      } else {
        clinicId = clinicId ?? b.clinic_id;
      }
    }
    if (!clinicId) return null;
    const [c] = await this.dataSource.query(
      `SELECT c.id, c."isActive" AS active, c.parent_clinic_id AS parent, c.parent_branch_id AS "parentBranch",
              p."isActive" AS "parentActive",
              (SELECT bool_and("isActive") FROM clinic_branch WHERE id = $2) AS "branchActive"
         FROM clinic c LEFT JOIN clinic p ON p.id = c.parent_clinic_id
        WHERE c.id = $1`,
      [clinicId, branchId],
    );
    if (!c) return null;
    return {
      clinicId: c.id as string,
      branchId,
      parentId: (c.parent as string) ?? null,
      parentBranchId: (c.parentBranch as string) ?? null,
      suspended: c.active === false || c.parentActive === false || c.branchActive === false,
    };
  }

  /** Every closed range touching [from, to] for a target. */
  async closedRanges(target: AvailabilityTarget, from: string | Date, to: string | Date): Promise<ClosedRange[]> {
    const a = day(from);
    const b = day(to);
    const out: ClosedRange[] = [];
    const s = await this.scope(target);

    if (s) {
      if (s.suspended) out.push({ reason: 'FACILITY_SUSPENDED', start: null, end: null });
      const rows: any[] = await this.dataSource.query(
        `SELECT to_char(start_date, 'YYYY-MM-DD') AS start, to_char(end_date, 'YYYY-MM-DD') AS "end",
                reason AS kind, note, service_id AS "serviceId"
           FROM facility_closure
          WHERE start_date <= $3::date AND end_date >= $2::date
            AND (
              -- the facility itself (whole, or this branch)
              (clinic_id = $1 AND (branch_id IS NULL OR branch_id = $4))
              -- its parent (whole, or the parent branch it sits in)
              OR (clinic_id = $5 AND (branch_id IS NULL OR branch_id = $6))
            )
            AND (service_id IS NULL OR service_id = $7)`,
        [s.clinicId, a, b, s.branchId, s.parentId, s.parentBranchId, target.serviceId ?? null],
      );
      for (const r of rows) {
        out.push({
          reason: r.serviceId ? 'SERVICE_CLOSED' : 'FACILITY_CLOSED',
          start: r.start,
          end: r.end,
          kind: r.kind,
          note: r.note,
        });
      }
    }

    if (target.doctorId) {
      const branch = s?.branchId ?? null;
      const leaves: any[] = await this.dataSource.query(
        `SELECT to_char(l."startDate", 'YYYY-MM-DD') AS start, to_char(l."endDate", 'YYYY-MM-DD') AS "end",
                l."leaveType" AS kind
           FROM doctor_leave_request l
          WHERE l.doctor_id = $1 AND l.status = 'APPROVED'
            AND l."startDate" <= $3::date AND l."endDate" >= $2::date
            AND (
              $4::uuid IS NULL
              OR EXISTS (SELECT 1 FROM doctor_leave_branch lb WHERE lb.leave_id = l.id AND lb.clinic_branch_id = $4)
              OR (NOT EXISTS (SELECT 1 FROM doctor_leave_branch lb WHERE lb.leave_id = l.id)
                  AND (l.branch_id IS NULL OR l.branch_id = $4))
            )`,
        [target.doctorId, a, b, branch],
      );
      for (const l of leaves) out.push({ reason: 'DOCTOR_ON_LEAVE', start: l.start, end: l.end, kind: l.kind });
    }
    return out;
  }

  /** Is the target closed on that date (Algeria calendar day)? */
  async closure(target: AvailabilityTarget, date: string | Date = new Date()): Promise<ClosureAnswer> {
    const d = day(date);
    const ranges = await this.closedRanges(target, d, addDays(d, 120));
    return answerFor(ranges, d);
  }

  /** Throws a translated-code conflict when closed; does nothing when open. */
  async assertOpen(target: AvailabilityTarget, date: string | Date = new Date()): Promise<void> {
    const a = await this.closure(target, date);
    if (!a.closed) return;
    throw new ConflictException({
      code: a.reason,
      until: a.until ?? null,
      kind: a.kind ?? null,
      message: closedMessage(a),
    });
  }

  /** Closed days ("YYYY-MM-DD") between two dates, both included — for slot generation and calendars. */
  async closedDates(target: AvailabilityTarget, from: string | Date, to: string | Date): Promise<Set<string>> {
    const a = day(from);
    const b = day(to);
    const ranges = await this.closedRanges(target, a, b);
    const out = new Set<string>();
    for (let d = a; d <= b; d = addDays(d, 1)) if (answerFor(ranges, d).closed) out.add(d);
    return out;
  }

  /**
   * Bulk, for lists (search results, pharmacy matching, facility pickers):
   * which of these facilities are closed as a whole on `date`, with the last
   * closed day (null = suspended / until further notice).
   */
  async closedFacilities(clinicIds: string[], date: string | Date = new Date()): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    if (!clinicIds.length) return out;
    const d = day(date);
    const rows: any[] = await this.dataSource.query(
      `SELECT c.id,
              (c."isActive" = false OR p."isActive" = false) AS suspended,
              (SELECT to_char(MAX(fc.end_date), 'YYYY-MM-DD') FROM facility_closure fc
                WHERE fc.branch_id IS NULL AND fc.service_id IS NULL
                  AND fc.clinic_id IN (c.id, c.parent_clinic_id)
                  AND fc.start_date <= $2::date AND fc.end_date >= $2::date) AS until
         FROM clinic c LEFT JOIN clinic p ON p.id = c.parent_clinic_id
        WHERE c.id = ANY($1::uuid[])`,
      [clinicIds, d],
    );
    for (const r of rows) {
      if (r.suspended) out.set(r.id, null);
      else if (r.until) out.set(r.id, r.until);
    }
    return out;
  }

  /** First open day from `from` (included), within `maxDays`; null if none. */
  async nextOpenDate(target: AvailabilityTarget, from: string | Date = new Date(), maxDays = 60): Promise<string | null> {
    const a = day(from);
    const ranges = await this.closedRanges(target, a, addDays(a, maxDays));
    for (let i = 0; i <= maxDays; i++) {
      const d = addDays(a, i);
      if (!answerFor(ranges, d).closed) return d;
    }
    return null;
  }
}

/** Pure: the answer for one day from a set of ranges (highest priority wins; `until` merges touching ranges). */
export function answerFor(ranges: ClosedRange[], d: string): ClosureAnswer {
  const covering = ranges
    .filter((r) => (r.start == null || r.start <= d) && (r.end == null || r.end >= d))
    .sort((x, y) => PRIORITY.indexOf(x.reason) - PRIORITY.indexOf(y.reason));
  const hit = covering[0];
  if (!hit) return { closed: false };
  let until = hit.end;
  if (until) {
    // a following closure of the same kind that starts the next day extends it
    let grew = true;
    while (grew && until) {
      grew = false;
      for (const r of ranges) {
        if (r.reason !== hit.reason || r.start == null) continue;
        if (r.start <= addDays(until, 1) && (r.end == null || r.end > until)) {
          until = r.end;
          grew = true;
        }
      }
    }
  }
  return { closed: true, reason: hit.reason, until, kind: hit.kind ?? null, note: hit.note ?? null };
}

/** English fallback message (the frontend translates by code). */
export function closedMessage(a: ClosureAnswer): string {
  const until = a.until ? ` until ${a.until}` : '';
  switch (a.reason) {
    case 'FACILITY_SUSPENDED':
      return 'This facility is not available';
    case 'DOCTOR_ON_LEAVE':
      return `The doctor is on leave${until}`;
    case 'SERVICE_CLOSED':
      return `This service is closed${until}`;
    default:
      return `This facility is closed${until}`;
  }
}

export { addDays as addIsoDays };
