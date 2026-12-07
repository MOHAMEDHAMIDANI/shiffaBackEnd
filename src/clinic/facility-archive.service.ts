import { BadRequestException, ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { DataSource, EntityManager } from 'typeorm';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { SearchIndexerService } from 'src/search/search.indexer.service';
import { queryRows } from 'src/common/utils/query-rows';

/** How long a closed branch / facility can be reopened. */
export const REOPEN_DAYS = 90;

/** Upcoming appointments of a closing branch: cancelled (patients told) or put in the "needs a new time" list. */
export type ClosingAppointments = 'CANCEL' | 'MOVE';

/** Answered by the appointment module (BranchClosingListener) through emitAsync. */
export const BRANCH_CLOSING_EVENT = 'facility.branch.closing';
export const BRANCH_REOPENING_EVENT = 'facility.branch.reopening';
export interface BranchClosingPayload {
  branchId: string;
  appointments: ClosingAppointments;
  reason: string;
}
export interface BranchClosingResult {
  cancelled: number;
  moved: number;
  blockedSlots: number;
  pausedSeries: string[];
}

/**
 * Tables that only hold a branch's set-up (hours, links, price list…). A branch
 * whose only rows are here has no history and may really be deleted; any row in
 * another table with a branch column (patients, visits, documents, invoices…)
 * is history and the branch can only be closed.
 */
const SETUP_TABLES = new Set([
  'appointment_day',
  'appointment_slot',
  'branch_queue',
  'billing_price_list',
  'clinic_staff',
  'conversation',
  'department',
  'doctor_availability',
  'doctor_branch_associations',
  'doctor_clinic',
  'doctor_leave_branch',
  'doctor_planning',
  'doctor_queue_schedule',
  'facility_closure',
  'facility_service',
  'pharmacy_cash_register',
  'pharmacy_product',
  'staff_branch_associations',
  'stock_location',
])

/** Facility-level history with a clinic_id (branch-level history is counted per branch). */
const FACILITY_HISTORY_TABLES = [
  'visit',
  'appointment',
  'billing_invoice',
  'ancillary_order',
  'prescription',
  'inpatient_admission',
  'queue_session',
  'imaging_study',
]

const conflict = (code: string, message: string, extra: Record<string, any> = {}) =>
  new HttpException({ code, message, ...extra }, HttpStatus.CONFLICT);

/**
 * Closing (archiving) a branch or a whole facility instead of deleting it.
 *
 *  close   history stays (records, invoices, chats); the branch is hidden from
 *          search, booking and every list; its doctors / staff are detached,
 *          its future slots blocked, its recurring series paused; upcoming
 *          appointments are cancelled (patients told) or moved to the "needs a
 *          new time" list. Blocked while a queue is open or a patient admitted.
 *  reopen  within REOPEN_DAYS: everything the closing switched off comes back.
 *  delete  only a branch / facility without any history (created by mistake).
 *
 * Only an owner of the facility (or a platform admin) may do any of it.
 */
@Injectable()
export class FacilityArchiveService {
  private readonly logger = new Logger(FacilityArchiveService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly events: EventEmitter2,
    private readonly access: PatientAccessService,
    private readonly searchIndexer: SearchIndexerService,
  ) {}

  // ─── who ────────────────────────────────────────────────────────────────

  async assertOwner(user: any, clinicId: string) {
    if (this.access.isPlatformAdmin(user)) return;
    const [row] = await this.dataSource.query(
      `SELECT 1 FROM clinic c LEFT JOIN clinic_owner co ON co.id = c.owner_id
        WHERE c.id = $1 AND (co.user_id = $2 OR c.solo_doctor_user_id = $2)
       UNION ALL
       SELECT 1 FROM facility_ownership WHERE clinic_id = $1 AND user_id = $2 AND is_active = true
       LIMIT 1`,
      [clinicId, user?.sub],
    );
    if (!row) throw new ForbiddenException({ code: 'FACILITY_OWNER_ONLY', message: 'Only an owner of this facility can do this' });
  }

  private async branchOf(clinicId: string, branchId: string) {
    const [b] = await this.dataSource.query(
      `SELECT id, clinic_id, concat_ws(', ', NULLIF(address, ''), NULLIF(commune, ''), NULLIF(wilaya, '')) AS name, "isMainBranch" AS main, closed_at FROM clinic_branch WHERE id = $1 AND clinic_id = $2`,
      [branchId, clinicId],
    );
    if (!b) throw new NotFoundException('Branch not found');
    return b as { id: string; clinic_id: string; name: string; main: boolean; closed_at: Date | null };
  }

  // ─── what is attached ───────────────────────────────────────────────────

  /** Rows of history pointing at a branch, per table (set-up tables left out). */
  private async branchHistory(branchId: string, m: EntityManager | DataSource = this.dataSource): Promise<Record<string, number>> {
    const cols: { table_name: string; column_name: string }[] = await m.query(
      `SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND column_name IN ('branch_id', 'clinic_branch_id')`,
    );
    const out: Record<string, number> = {};
    for (const { table_name: t, column_name: c } of cols) {
      if (SETUP_TABLES.has(t)) continue;
      const [r] = await m.query(`SELECT count(*)::int AS n FROM "${t}" WHERE "${c}" = $1`, [branchId]);
      if (r?.n) out[t] = r.n;
    }
    // set-up tables that still count as history
    const [booked] = await m.query(
      `SELECT count(*)::int AS n FROM appointment a JOIN appointment_slot s ON s.id = a.slot_id WHERE s.branch_id = $1`,
      [branchId],
    );
    if (booked?.n) out.appointment = booked.n;
    const [chats] = await m.query(
      `SELECT count(*)::int AS n FROM message msg JOIN conversation cv ON cv.id = msg.conversation_id WHERE cv.branch_id = $1`,
      [branchId],
    ).catch(() => [{ n: 0 }]);
    if (chats?.n) out.message = chats.n;
    return out;
  }

  private async branchImpact(branchId: string) {
    const q = async (sql: string) => Number((await this.dataSource.query(sql, [branchId]))[0]?.n ?? 0);
    return {
      upcomingAppointments: await q(
        `SELECT count(*)::int AS n FROM appointment a
           JOIN appointment_slot s ON s.id = a.slot_id JOIN appointment_day d ON d.id = s.appointment_day_id
          WHERE s.branch_id = $1 AND d.date >= CURRENT_DATE
            AND a.status IN ('PENDING', 'CONFIRMED', 'BOOKED', 'RESCHEDULED')`,
      ),
      openQueues: await q(`SELECT count(*)::int AS n FROM queue_session WHERE branch_id = $1 AND status IN ('OPEN', 'PAUSED')`),
      admittedPatients: await q(
        `SELECT count(*)::int AS n FROM inpatient_admission
          WHERE branch_id = $1 AND deleted_at IS NULL AND status IN ('ADMITTED', 'UNDER_TREATMENT')`,
      ),
      unpaidInvoices: await q(
        `SELECT count(*)::int AS n FROM billing_invoice WHERE branch_id = $1 AND status::text IN ('FINALIZED', 'PARTIALLY_PAID', 'OVERDUE', 'SENT')`,
      ).catch(() => 0),
      doctors: await q(`SELECT count(*)::int AS n FROM doctor_branch_associations WHERE branch_id = $1 AND "isActive" = true`),
      staff: await q(`SELECT count(*)::int AS n FROM staff_branch_associations WHERE branch_id = $1`),
      patients: await q(`SELECT count(DISTINCT patient_id)::int AS n FROM patient_clinic WHERE branch_id = $1`),
    };
  }

  /** What closing this branch would do / what stops it (shown before confirming). */
  async checkBranch(user: any, clinicId: string, branchId: string) {
    await this.assertOwner(user, clinicId);
    const b = await this.branchOf(clinicId, branchId);
    const [others] = await this.dataSource.query(
      `SELECT count(*)::int AS n FROM clinic_branch WHERE clinic_id = $1 AND id <> $2 AND closed_at IS NULL`,
      [clinicId, branchId],
    );
    const impact = await this.branchImpact(branchId);
    const history = await this.branchHistory(branchId);
    const blockers: string[] = [];
    if (!others?.n) blockers.push('LAST_OPEN_BRANCH');
    if (impact.openQueues) blockers.push('QUEUE_OPEN');
    if (impact.admittedPatients) blockers.push('PATIENTS_ADMITTED');
    return {
      branchId,
      name: b.name,
      closed: !!b.closed_at,
      ...impact,
      blockers,
      canClose: !b.closed_at && blockers.length === 0,
      /** no history at all: can be deleted for real */
      canDelete: Object.keys(history).length === 0,
      history,
      reopenDays: REOPEN_DAYS,
    };
  }

  // ─── close / reopen a branch ────────────────────────────────────────────

  async closeBranch(user: any, clinicId: string, branchId: string, body: { appointments?: ClosingAppointments; reason?: string }, opts: { allowLast?: boolean } = {}) {
    await this.assertOwner(user, clinicId);
    const b = await this.branchOf(clinicId, branchId);
    if (b.closed_at) throw conflict('BRANCH_ALREADY_CLOSED', 'This branch is already closed');
    const check = await this.checkBranch(user, clinicId, branchId);
    const blockers = check.blockers.filter((x) => !(opts.allowLast && x === 'LAST_OPEN_BRANCH'));
    if (blockers.length) throw conflict(blockers[0], `This branch cannot be closed yet: ${blockers.join(', ')}`, { blockers });
    const mode: ClosingAppointments = body?.appointments === 'MOVE' && !opts.allowLast ? 'MOVE' : 'CANCEL';
    const reason = String(body?.reason ?? '').trim().slice(0, 300) || 'Branch closed';

    // Appointments (cancel / move), future slots blocked, series paused: appointment module.
    const results = (await this.events.emitAsync(BRANCH_CLOSING_EVENT, { branchId, appointments: mode, reason } as BranchClosingPayload)) as BranchClosingResult[];
    const appt = results.find(Boolean) ?? { cancelled: 0, moved: 0, blockedSlots: 0, pausedSeries: [] };

    await this.dataSource.transaction(async (m) => {
      const doctorLinks: { id: string }[] = queryRows(await m.query(
        `UPDATE doctor_branch_associations SET "isActive" = false WHERE branch_id = $1 AND "isActive" = true RETURNING id`,
        [branchId],
      ));
      const staffLinks: any[] = await m.query(`SELECT * FROM staff_branch_associations WHERE branch_id = $1`, [branchId]);
      await m.query(`DELETE FROM staff_branch_associations WHERE branch_id = $1`, [branchId]);
      // the branch was someone's main branch: not any more (it stays in their history)
      const primaryOf: { id: string }[] = queryRows(await m.query(
        `UPDATE doctor SET primary_branch_id = NULL WHERE primary_branch_id = $1 RETURNING id`,
        [branchId],
      ));
      await m.query(
        `UPDATE clinic_branch
            SET "isActive" = false, closed_at = now(), closed_by = $2, close_reason = $3,
                close_snapshot = $4::jsonb
          WHERE id = $1`,
        [
          branchId,
          user?.sub ?? null,
          reason,
          JSON.stringify({
            doctorLinks: doctorLinks.map((r) => r.id),
            staffLinks,
            primaryOf: primaryOf.map((r) => r.id),
            pausedSeries: appt.pausedSeries,
            appointments: { mode, cancelled: appt.cancelled, moved: appt.moved },
          }),
        ],
      );
    });

    await this.searchIndexer.removeBranchById(branchId, clinicId).catch((e) => this.logger.warn(`index: ${e.message}`));
    this.events.emit('branch.closed', { branchId, clinicId, closedBy: user?.sub });
    this.logger.log(`Branch ${branchId} closed by ${user?.sub}: ${appt.cancelled} cancelled, ${appt.moved} moved`);
    return { closed: true, cancelled: appt.cancelled, moved: appt.moved, reopenUntil: new Date(Date.now() + REOPEN_DAYS * 86400000) };
  }

  async reopenBranch(user: any, clinicId: string, branchId: string, opts: { withFacility?: boolean } = {}) {
    await this.assertOwner(user, clinicId);
    const b = await this.branchOf(clinicId, branchId);
    if (!b.closed_at) throw conflict('BRANCH_NOT_CLOSED', 'This branch is not closed');
    if (Date.now() - new Date(b.closed_at).getTime() > REOPEN_DAYS * 86400000) {
      throw conflict('REOPEN_EXPIRED', `A branch can be reopened within ${REOPEN_DAYS} days of its closing`);
    }
    const [facility] = await this.dataSource.query(`SELECT closed_at FROM clinic WHERE id = $1`, [clinicId]);
    if (facility?.closed_at && !opts.withFacility) {
      throw conflict('FACILITY_CLOSED', 'Reopen the facility first');
    }
    const [row] = await this.dataSource.query(`SELECT close_snapshot FROM clinic_branch WHERE id = $1`, [branchId]);
    const snap = (row?.close_snapshot ?? {}) as Record<string, any>;

    await this.dataSource.transaction(async (m) => {
      if (snap.doctorLinks?.length) {
        await m.query(`UPDATE doctor_branch_associations SET "isActive" = true WHERE id = ANY($1::uuid[])`, [snap.doctorLinks]);
      }
      for (const link of snap.staffLinks ?? []) {
        const cols = Object.keys(link);
        if (!cols.length) continue;
        await m.query(
          `INSERT INTO staff_branch_associations (${cols.map((c) => `"${c}"`).join(', ')})
           VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) ON CONFLICT DO NOTHING`,
          cols.map((c) => (link[c] !== null && typeof link[c] === 'object' && !(link[c] instanceof Date) ? JSON.stringify(link[c]) : link[c])),
        );
      }
      if (snap.primaryOf?.length) {
        await m.query(
          `UPDATE doctor SET primary_branch_id = $1 WHERE id = ANY($2::uuid[]) AND primary_branch_id IS NULL`,
          [branchId, snap.primaryOf],
        );
      }
      await m.query(
        `UPDATE clinic_branch SET "isActive" = true, closed_at = NULL, closed_by = NULL, close_reason = NULL, close_snapshot = NULL WHERE id = $1`,
        [branchId],
      );
    });
    await this.events.emitAsync(BRANCH_REOPENING_EVENT, { branchId, pausedSeries: snap.pausedSeries ?? [] });
    await this.searchIndexer.reindexBranchById(branchId, clinicId).catch((e) => this.logger.warn(`index: ${e.message}`));
    this.events.emit('branch.reopened', { branchId, clinicId });
    return { reopened: true };
  }

  /** Real deletion: only a branch without any history (else close it). */
  async deleteBranch(user: any, clinicId: string, branchId: string) {
    await this.assertOwner(user, clinicId);
    const b = await this.branchOf(clinicId, branchId);
    const history = await this.branchHistory(branchId);
    if (Object.keys(history).length) {
      throw conflict('BRANCH_HAS_HISTORY', 'This branch has history (patients, visits, documents…): close it instead', { history });
    }
    if (!b.closed_at) {
      const [others] = await this.dataSource.query(
        `SELECT count(*)::int AS n FROM clinic_branch WHERE clinic_id = $1 AND id <> $2 AND closed_at IS NULL`,
        [clinicId, branchId],
      );
      if (!others?.n) throw conflict('LAST_OPEN_BRANCH', 'The last open branch cannot be deleted: delete or close the facility');
    }
    try {
      await this.dataSource.transaction(async (m) => this.purgeBranch(m, branchId));
    } catch (e: any) {
      // a reference no rule above knew about: refuse cleanly
      if (e?.code === '23503') throw conflict('BRANCH_HAS_HISTORY', 'This branch is still referenced: close it instead');
      throw e;
    }
    await this.searchIndexer.removeBranchById(branchId, clinicId).catch(() => undefined);
    this.events.emit('branch.deleted', { branchId, clinicId, clinicOwnerId: user?.sub });
    return { deleted: true };
  }

  /** Removes a history-free branch and its set-up rows. */
  private async purgeBranch(m: EntityManager, branchId: string) {
    await m.query(`DELETE FROM appointment_slot WHERE branch_id = $1`, [branchId]);
    await m.query(`DELETE FROM appointment_day WHERE branch_id = $1`, [branchId]);
    for (const t of ['branch_queue', 'doctor_availability', 'doctor_queue_schedule', 'billing_price_list', 'stock_location', 'pharmacy_cash_register', 'pharmacy_product', 'facility_service']) {
      await m.query(`DELETE FROM "${t}" WHERE branch_id = $1`, [branchId]).catch((e: any) => {
        if (e?.code !== '42P01' && e?.code !== '42703') throw e; // table / column absent here
      });
    }
    await m.query(`UPDATE doctor SET primary_branch_id = NULL WHERE primary_branch_id = $1`, [branchId]);
    await m.query(`DELETE FROM clinic_branch WHERE id = $1`, [branchId]);
  }

  // ─── the whole facility ─────────────────────────────────────────────────

  async checkFacility(user: any, clinicId: string) {
    await this.assertOwner(user, clinicId);
    const [c] = await this.dataSource.query(`SELECT id, name, closed_at FROM clinic WHERE id = $1`, [clinicId]);
    if (!c) throw new NotFoundException('Facility not found');
    const branches: { id: string; name: string; closed_at: Date | null }[] = await this.dataSource.query(
      `SELECT id, concat_ws(', ', NULLIF(address, ''), NULLIF(commune, ''), NULLIF(wilaya, '')) AS name, closed_at FROM clinic_branch WHERE clinic_id = $1 ORDER BY "isMainBranch" DESC, "createdAt"`,
      [clinicId],
    );
    const per = [];
    let empty = true;
    const totals = { upcomingAppointments: 0, openQueues: 0, admittedPatients: 0, unpaidInvoices: 0, doctors: 0, staff: 0, patients: 0 };
    for (const b of branches) {
      const impact = await this.branchImpact(b.id);
      const history = await this.branchHistory(b.id);
      if (Object.keys(history).length) empty = false;
      for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += impact[k];
      per.push({ id: b.id, name: b.name, closed: !!b.closed_at, ...impact });
    }
    for (const t of FACILITY_HISTORY_TABLES) {
      if (!empty) break;
      const [r] = await this.dataSource.query(`SELECT count(*)::int AS n FROM "${t}" WHERE clinic_id = $1`, [clinicId]).catch(() => [{ n: 0 }]);
      if (r?.n) empty = false;
    }
    const blockers: string[] = [];
    if (totals.openQueues) blockers.push('QUEUE_OPEN');
    if (totals.admittedPatients) blockers.push('PATIENTS_ADMITTED');
    return {
      clinicId,
      name: c.name,
      closed: !!c.closed_at,
      branches: per,
      ...totals,
      blockers,
      canClose: !c.closed_at && blockers.length === 0,
      canDelete: empty,
      reopenDays: REOPEN_DAYS,
    };
  }

  async closeFacility(user: any, clinicId: string, body: { reason?: string }) {
    const check = await this.checkFacility(user, clinicId);
    if (check.closed) throw conflict('FACILITY_ALREADY_CLOSED', 'This facility is already closed');
    if (check.blockers.length) throw conflict(check.blockers[0], `This facility cannot be closed yet: ${check.blockers.join(', ')}`, { blockers: check.blockers });
    const reason = String(body?.reason ?? '').trim().slice(0, 300) || 'Facility closed';
    let cancelled = 0;
    // every open branch: there is no other branch to move appointments to
    for (const b of check.branches.filter((x) => !x.closed)) {
      const r = await this.closeBranch(user, clinicId, b.id, { appointments: 'CANCEL', reason }, { allowLast: true });
      cancelled += r.cancelled;
    }
    await this.dataSource.query(
      `UPDATE clinic SET "isActive" = false, closed_at = now(), closed_by = $2, close_reason = $3 WHERE id = $1`,
      [clinicId, user?.sub ?? null, reason],
    );
    await this.searchIndexer.removeClinicById(clinicId, check.branches.map((b) => b.id)).catch(() => undefined);
    this.events.emit('facility.closed', { clinicId, closedBy: user?.sub });
    return { closed: true, cancelled, reopenUntil: new Date(Date.now() + REOPEN_DAYS * 86400000) };
  }

  /** Reopens the facility and the branches closed with it. */
  async reopenFacility(user: any, clinicId: string) {
    await this.assertOwner(user, clinicId);
    const [c] = await this.dataSource.query(`SELECT closed_at FROM clinic WHERE id = $1`, [clinicId]);
    if (!c) throw new NotFoundException('Facility not found');
    if (!c.closed_at) throw conflict('FACILITY_NOT_CLOSED', 'This facility is not closed');
    if (Date.now() - new Date(c.closed_at).getTime() > REOPEN_DAYS * 86400000) {
      throw conflict('REOPEN_EXPIRED', `A facility can be reopened within ${REOPEN_DAYS} days of its closing`);
    }
    // the branches closed together with the facility (same moment, give or take the loop)
    const branches: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM clinic_branch WHERE clinic_id = $1 AND closed_at >= $2::timestamptz - interval '10 minutes'`,
      [clinicId, c.closed_at],
    );
    for (const b of branches) await this.reopenBranch(user, clinicId, b.id, { withFacility: true });
    await this.dataSource.query(
      `UPDATE clinic SET "isActive" = true, closed_at = NULL, closed_by = NULL, close_reason = NULL WHERE id = $1`,
      [clinicId],
    );
    await this.searchIndexer.reindexClinicById(clinicId).catch(() => undefined);
    this.events.emit('facility.reopened', { clinicId });
    return { reopened: true, branches: branches.length };
  }

  /** Real deletion of a facility without any history. */
  async deleteFacility(user: any, clinicId: string, hardDelete: () => Promise<void>) {
    const check = await this.checkFacility(user, clinicId);
    if (!check.canDelete) {
      throw conflict('FACILITY_HAS_HISTORY', 'This facility has history (patients, visits, documents…): close it instead');
    }
    try {
      await this.dataSource.transaction(async (m) => {
        for (const b of check.branches) await this.purgeBranch(m, b.id);
      });
      await hardDelete();
    } catch (e: any) {
      if (e?.code === '23503' || e?.driverError?.code === '23503') {
        throw conflict('FACILITY_HAS_HISTORY', 'This facility is still referenced: close it instead');
      }
      throw e;
    }
    return { deleted: true };
  }

  /** Closed facilities of the user (Manage page: reopen within REOPEN_DAYS). */
  async closedFacilities(user: any) {
    return this.dataSource.query(
      `SELECT c.id, c.name, c.facility_type AS "facilityType", c.closed_at AS "closedAt", c.close_reason AS "closeReason",
              c.closed_at + interval '${REOPEN_DAYS} days' AS "reopenUntil"
         FROM clinic c
         LEFT JOIN clinic_owner co ON co.id = c.owner_id
        WHERE c.closed_at IS NOT NULL
          AND (co.user_id = $1 OR c.solo_doctor_user_id = $1
               OR EXISTS (SELECT 1 FROM facility_ownership fo WHERE fo.clinic_id = c.id AND fo.user_id = $1 AND fo.is_active = true))
        ORDER BY c.closed_at DESC`,
      [user?.sub],
    );
  }
}

/** Kept for callers that validate a body. */
export function parseClosingMode(v: unknown): ClosingAppointments {
  if (v === 'CANCEL' || v === 'MOVE' || v == null) return (v as ClosingAppointments) ?? 'CANCEL';
  throw new BadRequestException({ code: 'CLOSING_MODE_INVALID', message: 'appointments must be CANCEL or MOVE' });
}
