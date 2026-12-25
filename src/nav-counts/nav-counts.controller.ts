import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthGuard } from 'src/auth/auth.guard';
import { Scope } from 'src/common/scope/scope.decorator';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Small numbers shown next to the side-menu items (keys = menu item keys):
 *   queue        patients waiting today (my queue + the shared branch queue; whole branch for staff)
 *   appointments today's live appointments (mine + the shared book; whole branch for staff)
 *   records      my access requests approved today
 *   patients     referrals sent to me and not answered yet
 *   staff        staff leave requests waiting for approval (facility)
 *   availability / doctors  doctor leave requests waiting for approval (facility)
 *   dispensing   patient prescriptions sent to this pharmacy, not handled yet
 *   requests / orders  new radiology / lab orders sent to this centre
 *   invitations  facilities inviting me as a doctor, not answered yet
 *   worklist     radiology: patients waiting in today's queue
 * Every count is scoped to the caller; failures return 0, never an error.
 */
@Controller('nav-counts')
@UseGuards(AuthGuard)
export class NavCountsController {
  constructor(private readonly dataSource: DataSource) {}

  @Scope({ kind: 'clinic', in: 'query', key: 'branchId', optional: true })
  @Get()
  async counts(@Req() req: any, @Query('branchId') branchId?: string, @Query('clinicId') clinicId?: string) {
    const userId: string = req.user?.sub;
    const branch = branchId && UUID_RE.test(branchId) ? branchId : null;
    const rawClinic = (clinicId && UUID_RE.test(clinicId) ? clinicId : null) || req.user?.activeFacilityId || null;
    const q = async (sql: string, params: any[]) => {
      try {
        const rows = await this.dataSource.query(sql, params);
        return Number(rows?.[0]?.n ?? 0);
      } catch {
        return 0;
      }
    };
    const doctorRows = await this.dataSource.query('SELECT id FROM doctor WHERE user_id = $1 LIMIT 1', [userId]).catch(() => []);
    const doctorId: string | null = doctorRows?.[0]?.id ?? null;
    // A doctor sees his own work; staff / owners see the whole branch.
    const asDoctor = !!doctorId && ['DOCTOR'].includes(req.user?.activeRole || req.user?.role);

    const [queue, appointments, records, patients, invitations] = await Promise.all([
      branch
        ? q(
            `SELECT COUNT(*) AS n FROM queue_ticket t
             JOIN queue_session s ON s.id = t.queue_session_id
             WHERE s.branch_id = $1 AND s.date = CURRENT_DATE AND t.status = 'WAITING'
               AND ($2::uuid IS NULL OR s.doctor_id = $2 OR (s.owner_type = 'BRANCH'
                    AND (t.assigned_doctor_id IS NULL OR t.assigned_doctor_id = $2)))`,
            [branch, asDoctor ? doctorId : null],
          )
        : 0,
      branch
        ? q(
            `SELECT COUNT(*) AS n FROM appointment a
             JOIN appointment_slot sl ON sl.id = a.slot_id
             JOIN appointment_day d ON d.id = sl.appointment_day_id
             WHERE d.branch_id = $1 AND d.date = CURRENT_DATE
               AND a.status IN ('PENDING', 'CONFIRMED', 'BOOKED', 'CHECKED_IN')
               AND ($2::uuid IS NULL OR a.doctor_id = $2 OR a.doctor_id IS NULL)`,
            [branch, asDoctor ? doctorId : null],
          )
        : 0,
      q(
        `SELECT COUNT(*) AS n FROM permission_request
         WHERE "requestedBy" = $1 AND status = 'APPROVED' AND "respondedAt" >= CURRENT_DATE`,
        [userId],
      ),
      doctorId ? q(`SELECT COUNT(*) AS n FROM referral WHERE to_doctor_id = $1 AND status = 'SENT'`, [doctorId]) : 0,
      doctorId ? q(`SELECT COUNT(*) AS n FROM clinic_join_request WHERE doctor_id = $1 AND status = 'PENDING'`, [doctorId]) : 0,
    ]);
    // Facility-level counts only for people who work there.
    let clinic: string | null = null;
    if (rawClinic) {
      const ok = await this.dataSource.query(
        `SELECT 1 FROM clinic_staff WHERE user_id = $1 AND clinic_id = $2 AND status = 'ACTIVE'
         UNION SELECT 1 FROM facility_ownership WHERE user_id = $1 AND clinic_id = $2
         UNION SELECT 1 FROM clinic c JOIN clinic_owner o ON o.id = c.owner_id WHERE o.user_id = $1 AND c.id = $2
         LIMIT 1`,
        [userId, rawClinic],
      ).catch(() => []);
      if (ok.length) clinic = rawClinic;
    }
    const [staffLeave, doctorLeave, dispensing, radiologyNew, labNew, worklist] = clinic
      ? await Promise.all([
          q(`SELECT COUNT(*) AS n FROM staff_leave l JOIN clinic_staff s ON s.id = l.staff_id
             WHERE s.clinic_id = $1 AND l.status = 'PENDING'`, [clinic]),
          q(`SELECT COUNT(*) AS n FROM doctor_leave_request WHERE clinic_id = $1 AND status = 'PENDING'`, [clinic]),
          q(`SELECT COUNT(*) AS n FROM pharmacy_rx_request WHERE clinic_id = $1 AND status = 'SENT'`, [clinic]),
          q(`SELECT COUNT(*) AS n FROM ancillary_order WHERE destination_clinic_id = $1 AND type = 'RADIOLOGY' AND status = 'SUBMITTED'`, [clinic]),
          q(`SELECT COUNT(*) AS n FROM ancillary_order WHERE destination_clinic_id = $1 AND type = 'LAB' AND status = 'SUBMITTED'`, [clinic]),
          q(`SELECT COUNT(*) AS n FROM queue_ticket t JOIN queue_session s ON s.id = t.queue_session_id
             WHERE s.clinic_id = $1 AND s.date = CURRENT_DATE AND s.owner_type = 'DEPARTMENT' AND t.status = 'WAITING'`, [clinic]),
        ])
      : [0, 0, 0, 0, 0, 0];

    return {
      queue: queue || worklist,
      appointments,
      records,
      patients,
      invitations,
      staff: staffLeave,
      availability: doctorLeave,
      doctors: doctorLeave,
      dispensing,
      requests: radiologyNew,
      orders: labNew,
      worklist,
    };
  }
}
