import { resolveSpecialty } from 'src/specialty/catalog/specialty-catalog.service';
import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

const num = (v: any) => (v == null ? 0 : Number(v));
const ROOT = `c.parent_clinic_id IS NULL AND c.deleted_at IS NULL`;
const OWNER_ROLES = `('CLINIC_OWNER','PHARMACY_OWNER','LAB_OWNER','RADIOLOGY_OWNER','HOSPITAL_OWNER')`;
/** Billing invoices that count as real revenue (not drafts / cancelled). */
const BILLED = `inv.deleted_at IS NULL AND inv.status::text NOT IN ('DRAFT','CANCELLED','VOID')`;

export interface Range {
  from: Date;
  to: Date;
  /** Same-length window right before `from` (for deltas) */
  prevFrom: Date;
  prevTo: Date;
}

export function parseRange(fromStr?: string, toStr?: string): Range {
  const to = toStr ? new Date(toStr) : new Date();
  if (toStr && /^\d{4}-\d{2}-\d{2}$/.test(toStr)) to.setHours(23, 59, 59, 999);
  const from = fromStr
    ? new Date(fromStr)
    : new Date(to.getFullYear(), to.getMonth(), 1);
  const len = Math.max(1, to.getTime() - from.getTime());
  return {
    from,
    to,
    prevFrom: new Date(from.getTime() - len),
    prevTo: new Date(from.getTime() - 1),
  };
}

/** % change vs previous period; null when there is nothing to compare. */
export const delta = (cur: number, prev: number) =>
  prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : cur > 0 ? null : 0;

/**
 * Deep, cross-tenant analytics for the admin portal: platform-wide trends and
 * 360° views of an owner, facility, doctor or user. Metadata and counts only —
 * never medical content.
 */
@Injectable()
export class AdminInsightsService {
  constructor(private readonly dataSource: DataSource) {}

  private q<T = any>(sql: string, params: any[] = []): Promise<T[]> {
    return this.dataSource.query(sql, params);
  }

  // ─── Platform activity (dashboard v2 additions) ────────────────────────

  async platformActivity(r: Range) {
    const P = [r.from, r.to, r.prevFrom, r.prevTo];
    const [
      [users],
      [appts],
      bySource,
      byFacilityType,
      [care],
      [billing],
      [funnel],
      topDoctors,
      topSpecialties,
      atRisk,
    ] = await Promise.all([
      this.q(
        `
          SELECT
            (SELECT COUNT(*) FROM "user" WHERE "lastLogin" > now() - interval '1 day')::int AS "active1",
            (SELECT COUNT(*) FROM "user" WHERE "lastLogin" > now() - interval '7 days')::int AS "active7",
            (SELECT COUNT(*) FROM "user" WHERE "lastLogin" > now() - interval '30 days')::int AS "active30",
            (SELECT COUNT(*) FROM "user" WHERE "createdAt" BETWEEN $1 AND $2)::int AS "newUsers",
            (SELECT COUNT(*) FROM "user" WHERE "createdAt" BETWEEN $3 AND $4)::int AS "newUsersPrev",
            (SELECT COUNT(*) FROM patient WHERE "createdAt" BETWEEN $1 AND $2)::int AS "newPatients",
            (SELECT COUNT(*) FROM patient WHERE "createdAt" BETWEEN $3 AND $4)::int AS "newPatientsPrev",
            (SELECT COALESCE(json_object_agg(role, n), '{}') FROM (SELECT role, COUNT(*)::int n FROM "user" GROUP BY role) x) AS "byRole"`,
        P,
      ),
      this.q(
        `
          SELECT
            COUNT(*) FILTER (WHERE a."createdAt" BETWEEN $1 AND $2)::int AS cur,
            COUNT(*) FILTER (WHERE a."createdAt" BETWEEN $3 AND $4)::int AS prev,
            COUNT(*) FILTER (WHERE a."createdAt" BETWEEN $1 AND $2 AND a.status = 'NO_SHOW')::int AS "noShow",
            COUNT(*) FILTER (WHERE a."createdAt" BETWEEN $1 AND $2 AND a.status = 'CANCELLED')::int AS cancelled,
            COUNT(*) FILTER (WHERE a."createdAt" BETWEEN $1 AND $2 AND a.status = 'COMPLETED')::int AS completed
          FROM appointment a`,
        P,
      ),
      this.q(
        `SELECT COALESCE(a."bookingSource", 'UNKNOWN') AS source, COUNT(*)::int AS n
                  FROM appointment a WHERE a."createdAt" BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 2 DESC`,
        [r.from, r.to],
      ),
      this.q(
        `SELECT c.facility_type AS type, COUNT(*)::int AS n
                  FROM appointment a JOIN clinic c ON c.id = a.clinic_id
                 WHERE a."createdAt" BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 2 DESC`,
        [r.from, r.to],
      ),
      this.q(
        `
          SELECT
            (SELECT COUNT(*) FROM visit v WHERE v.deleted_at IS NULL AND v.visit_date BETWEEN $1 AND $2)::int AS visits,
            (SELECT COUNT(*) FROM visit v WHERE v.deleted_at IS NULL AND v.visit_date BETWEEN $3 AND $4)::int AS "visitsPrev",
            (SELECT COUNT(*) FROM prescription p WHERE p."createdAt" BETWEEN $1 AND $2)::int AS prescriptions,
            (SELECT COUNT(*) FROM prescription p WHERE p."createdAt" BETWEEN $3 AND $4)::int AS "prescriptionsPrev",
            (SELECT COUNT(*) FROM queue_ticket t WHERE t.status = 'COMPLETED' AND t."createdAt" BETWEEN $1 AND $2)::int AS "queueServed",
            (SELECT COUNT(*) FROM queue_ticket t WHERE t.status = 'COMPLETED' AND t."createdAt" BETWEEN $3 AND $4)::int AS "queueServedPrev",
            (SELECT ROUND(AVG(EXTRACT(EPOCH FROM (t."calledAt" - t."joinedAt")) / 60)::numeric, 1)
               FROM queue_ticket t WHERE t."calledAt" IS NOT NULL AND t."joinedAt" IS NOT NULL
                AND t."calledAt" > t."joinedAt" AND t."createdAt" BETWEEN $1 AND $2) AS "avgWaitMin",
            (SELECT COUNT(*) FROM ancillary_order o WHERE o.type = 'LAB' AND o.created_at BETWEEN $1 AND $2)::int AS "labOrders",
            (SELECT COUNT(*) FROM ancillary_order o WHERE o.type = 'RADIOLOGY' AND o.created_at BETWEEN $1 AND $2)::int AS "radiologyOrders",
            (SELECT COUNT(*) FROM imaging_study s WHERE s.created_at BETWEEN $1 AND $2)::int AS "imagingStudies",
            (SELECT COUNT(*) FROM video_consultation v WHERE v."createdAt" BETWEEN $1 AND $2)::int AS teleconsultations`,
        P,
      ),
      this.q(
        `
          SELECT
            COALESCE(SUM(inv.total_amount) FILTER (WHERE inv.created_at BETWEEN $1 AND $2), 0) AS invoiced,
            COALESCE(SUM(inv.paid_amount)  FILTER (WHERE inv.created_at BETWEEN $1 AND $2), 0) AS collected,
            COALESCE(SUM(inv.paid_amount)  FILTER (WHERE inv.created_at BETWEEN $3 AND $4), 0) AS "collectedPrev",
            COUNT(*) FILTER (WHERE inv.created_at BETWEEN $1 AND $2)::int AS invoices
          FROM billing_invoice inv WHERE ${BILLED}`,
        P,
      ),
      this.q(`
          SELECT
            (SELECT COUNT(*) FROM clinic_applications)::int AS applications,
            (SELECT COUNT(*) FROM clinic_applications WHERE status = 'APPROVED')::int AS approved,
            (SELECT COUNT(*) FROM clinic c WHERE ${ROOT})::int AS facilities,
            (SELECT COUNT(DISTINCT c.id) FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id
               JOIN "user" u ON u.id = co.user_id WHERE ${ROOT} AND u."lastLogin" IS NOT NULL)::int AS "ownerLoggedIn",
            (SELECT COUNT(DISTINCT a.clinic_id) FROM appointment a JOIN clinic c ON c.id = a.clinic_id WHERE ${ROOT})::int AS "withAppointment",
            (SELECT COUNT(DISTINCT p.clinic_id) FROM subscription_payment p WHERE p.status = 'CONFIRMED')::int AS paying,
            (SELECT COUNT(*) FROM clinic_subscription s JOIN clinic c ON c.id = s.clinic_id
              WHERE ${ROOT} AND s.status = 'EXPIRED')::int AS churned`),
      this.q(
        `
          SELECT d.id, u."firstName", u."lastName", d.specialization, COUNT(a.id)::int AS appointments,
                 COUNT(DISTINCT COALESCE(a.patient_id::text, a.user_id::text))::int AS patients
            FROM appointment a JOIN doctor d ON d.id = a.doctor_id JOIN "user" u ON u.id = d.user_id
           WHERE a."createdAt" BETWEEN $1 AND $2
           GROUP BY d.id, u."firstName", u."lastName", d.specialization ORDER BY appointments DESC LIMIT 8`,
        [r.from, r.to],
      ),
      this.q(
        `
          SELECT COALESCE(NULLIF(d.specialization, ''), '—') AS specialty, COUNT(a.id)::int AS appointments,
                 COUNT(DISTINCT d.id)::int AS doctors
            FROM doctor d LEFT JOIN appointment a ON a.doctor_id = d.id AND a."createdAt" BETWEEN $1 AND $2
           GROUP BY 1 ORDER BY appointments DESC, doctors DESC`,
        [r.from, r.to],
      ),
      this.q(`
          SELECT c.id, c.name, c.facility_type AS "facilityType", s.status AS "subscriptionStatus",
                 GREATEST(
                   (SELECT MAX(a."createdAt") FROM appointment a WHERE a.clinic_id = c.id),
                   (SELECT MAX(v.visit_date) FROM visit v WHERE v.clinic_id = c.id),
                   (SELECT MAX(u."lastLogin") FROM clinic_owner co JOIN "user" u ON u.id = co.user_id WHERE co.id = c.owner_id)
                 ) AS "lastActivity"
            FROM clinic c LEFT JOIN clinic_subscription s ON s.clinic_id = c.id
           WHERE ${ROOT} AND COALESCE(s.status::text, '') IN ('ACTIVE','TRIAL','GRACE')
             AND NOT EXISTS (SELECT 1 FROM appointment a WHERE a.clinic_id = c.id AND a."createdAt" > now() - interval '14 days')
             AND NOT EXISTS (SELECT 1 FROM visit v WHERE v.clinic_id = c.id AND v.visit_date > now() - interval '14 days')
           ORDER BY "lastActivity" ASC NULLS FIRST LIMIT 10`),
    ]);

    const apptCur = num(appts.cur);
    return {
      users: {
        active1: num(users.active1),
        active7: num(users.active7),
        active30: num(users.active30),
        newUsers: num(users.newUsers),
        newUsersDelta: delta(num(users.newUsers), num(users.newUsersPrev)),
        newPatients: num(users.newPatients),
        newPatientsDelta: delta(
          num(users.newPatients),
          num(users.newPatientsPrev),
        ),
        byRole: users.byRole || {},
      },
      appointments: {
        total: apptCur,
        delta: delta(apptCur, num(appts.prev)),
        completed: num(appts.completed),
        noShowRate: apptCur
          ? Math.round((num(appts.noShow) / apptCur) * 1000) / 10
          : 0,
        cancelRate: apptCur
          ? Math.round((num(appts.cancelled) / apptCur) * 1000) / 10
          : 0,
        bySource: bySource.map((x) => ({ source: x.source, count: num(x.n) })),
        byFacilityType: byFacilityType.map((x) => ({
          type: x.type,
          count: num(x.n),
        })),
      },
      care: {
        visits: num(care.visits),
        visitsDelta: delta(num(care.visits), num(care.visitsPrev)),
        prescriptions: num(care.prescriptions),
        prescriptionsDelta: delta(
          num(care.prescriptions),
          num(care.prescriptionsPrev),
        ),
        queueServed: num(care.queueServed),
        queueServedDelta: delta(
          num(care.queueServed),
          num(care.queueServedPrev),
        ),
        avgWaitMin: care.avgWaitMin == null ? null : Number(care.avgWaitMin),
        labOrders: num(care.labOrders),
        radiologyOrders: num(care.radiologyOrders),
        imagingStudies: num(care.imagingStudies),
        teleconsultations: num(care.teleconsultations),
      },
      facilityBilling: {
        invoiced: num(billing.invoiced),
        collected: num(billing.collected),
        collectedDelta: delta(
          num(billing.collected),
          num(billing.collectedPrev),
        ),
        invoices: num(billing.invoices),
      },
      funnel: [
        { step: 'applications', count: num(funnel.applications) },
        { step: 'approved', count: num(funnel.approved) },
        { step: 'facilities', count: num(funnel.facilities) },
        { step: 'owner_logged_in', count: num(funnel.ownerLoggedIn) },
        { step: 'first_appointment', count: num(funnel.withAppointment) },
        { step: 'paying', count: num(funnel.paying) },
      ],
      churned: num(funnel.churned),
      topDoctors: topDoctors.map((d) => ({
        ...d,
        appointments: num(d.appointments),
        patients: num(d.patients),
      })),
      // Merged on the catalog key so legacy spellings of one specialty count together.
      topSpecialties: mergeSpecialties(topSpecialties as any[], num),
      atRisk,
    };
  }

  // ─── Long-range analytics page ─────────────────────────────────────────

  async analytics(months = 12) {
    const m = Math.min(36, Math.max(3, Number(months) || 12));
    const [series, cohorts, heatmap, wilayas, revenueByPlan] =
      await Promise.all([
        this.q(
          `
        WITH months AS (
          SELECT generate_series(date_trunc('month', now()) - make_interval(months => $1 - 1),
                                 date_trunc('month', now()), interval '1 month') AS m)
        SELECT to_char(m.m, 'YYYY-MM') AS month,
          (SELECT COUNT(*) FROM "user" u WHERE date_trunc('month', u."createdAt") = m.m)::int AS users,
          (SELECT COUNT(*) FROM patient p WHERE date_trunc('month', p."createdAt") = m.m)::int AS patients,
          (SELECT COUNT(*) FROM doctor d WHERE date_trunc('month', d."createdAt") = m.m)::int AS doctors,
          (SELECT COUNT(*) FROM clinic c WHERE ${ROOT} AND date_trunc('month', c."createdAt") = m.m)::int AS facilities,
          (SELECT COUNT(*) FROM appointment a WHERE date_trunc('month', a."createdAt") = m.m)::int AS appointments,
          (SELECT COUNT(*) FROM visit v WHERE v.deleted_at IS NULL AND date_trunc('month', v.visit_date) = m.m)::int AS visits,
          (SELECT COUNT(*) FROM prescription p WHERE date_trunc('month', p."createdAt") = m.m)::int AS prescriptions,
          (SELECT COUNT(*) FROM ancillary_order o WHERE o.type IN ('LAB','RADIOLOGY') AND date_trunc('month', o.created_at) = m.m)::int AS orders,
          (SELECT COALESCE(SUM(inv.paid_amount),0) FROM billing_invoice inv WHERE ${BILLED} AND date_trunc('month', inv.created_at) = m.m) AS "facilityRevenue",
          (SELECT COALESCE(SUM(sp.amount_dzd),0) FROM subscription_payment sp WHERE sp.status = 'CONFIRMED' AND date_trunc('month', sp.confirmed_at) = m.m) AS "platformRevenue",
          (SELECT COUNT(*) FROM "user" u WHERE u."createdAt" < m.m + interval '1 month')::int AS "cumulativeUsers",
          (SELECT COUNT(*) FROM clinic c WHERE ${ROOT} AND c."createdAt" < m.m + interval '1 month')::int AS "cumulativeFacilities"
        FROM months m ORDER BY m.m`,
          [m],
        ),
        // Users grouped by sign-up month: how many came back in the last 30 days
        this.q(
          `
        SELECT to_char(date_trunc('month', u."createdAt"), 'YYYY-MM') AS month, COUNT(*)::int AS signed_up,
               COUNT(*) FILTER (WHERE u."lastLogin" > now() - interval '30 days')::int AS active30
          FROM "user" u WHERE u."createdAt" > date_trunc('month', now()) - make_interval(months => $1 - 1)
         GROUP BY 1 ORDER BY 1`,
          [m],
        ),
        // When are appointments scheduled (slot start), weekday x hour, last 90 days
        this.q(`
        SELECT EXTRACT(ISODOW FROM (ad.date + s."startTime"))::int AS dow, EXTRACT(HOUR FROM s."startTime")::int AS hour, COUNT(*)::int AS n
          FROM appointment a JOIN appointment_slot s ON s.id = a.slot_id JOIN appointment_day ad ON ad.id = s.appointment_day_id
         WHERE (ad.date + s."startTime") > now() - interval '90 days'
         GROUP BY 1, 2`),
        this.q(`
        SELECT w.wilaya,
          COUNT(DISTINCT w.clinic_id)::int AS facilities,
          (SELECT COUNT(DISTINCT dba.doctor_id) FROM doctor_branch_associations dba JOIN clinic_branch b ON b.id = dba.branch_id
            WHERE COALESCE(NULLIF(b.wilaya,''),'—') = w.wilaya AND dba."isActive")::int AS doctors,
          (SELECT COUNT(*) FROM appointment a JOIN clinic_branch b ON b.clinic_id = a.clinic_id AND b."isMainBranch"
            WHERE COALESCE(NULLIF(b.wilaya,''),'—') = w.wilaya AND a."createdAt" > now() - interval '30 days')::int AS "appointments30d",
          (SELECT COUNT(*) FROM patient p WHERE COALESCE(NULLIF(p.wilaya,''),'—') = w.wilaya)::int AS patients
        FROM (SELECT COALESCE(NULLIF(b.wilaya,''),'—') AS wilaya, b.clinic_id
                FROM clinic_branch b JOIN clinic c ON c.id = b.clinic_id WHERE ${ROOT}) w
        GROUP BY w.wilaya ORDER BY facilities DESC, w.wilaya`),
        this.q(`
        SELECT pl.name, pl.tier, COUNT(*)::int AS facilities,
               COALESCE(SUM(COALESCE(o.yearly_price_dzd, pl.yearly_price_dzd)), 0) AS arr
          FROM clinic_subscription s JOIN clinic c ON c.id = s.clinic_id
          JOIN subscription_plan pl ON pl.id = s.plan_id
          LEFT JOIN clinic_plan_override o ON o.clinic_id = s.clinic_id AND o.plan_id = s.plan_id
         WHERE ${ROOT} AND s.status IN ('ACTIVE','GRACE')
         GROUP BY pl.name, pl.tier ORDER BY arr DESC`),
      ]);

    return {
      months: m,
      series: series.map((x) => {
        const o: any = { month: x.month };
        for (const [k, v] of Object.entries(x))
          if (k !== 'month') o[k] = num(v);
        return o;
      }),
      cohorts: cohorts.map((c) => ({
        month: c.month,
        signedUp: num(c.signed_up),
        active30: num(c.active30),
        rate: num(c.signed_up)
          ? Math.round((num(c.active30) / num(c.signed_up)) * 100)
          : 0,
      })),
      heatmap: heatmap.map((h) => ({
        dow: num(h.dow),
        hour: num(h.hour),
        count: num(h.n),
      })),
      wilayas,
      revenueByPlan: revenueByPlan.map((p) => ({
        ...p,
        facilities: num(p.facilities),
        arr: num(p.arr),
      })),
    };
  }

  // ─── Owner 360 ─────────────────────────────────────────────────────────

  async owner(userId: string) {
    const [owner] = await this.q(
      `SELECT u.id, u."firstName", u."lastName", u.email, u."phoneNumber", u.role, (u.suspended_at IS NULL) AS "isActive",
              u."lastLogin", u."createdAt", co."maxClinics", co."businessLicense"
         FROM "user" u LEFT JOIN clinic_owner co ON co.user_id = u.id
        WHERE u.id = $1 AND (u.role IN ${OWNER_ROLES} OR co.id IS NOT NULL
              OR EXISTS (SELECT 1 FROM facility_ownership fo WHERE fo.user_id = u.id AND fo.is_active = true))`,
      [userId],
    );
    if (!owner) throw new NotFoundException('Owner not found');
    const facilities = await this.q(
      `SELECT c.id, c.name, c.facility_type AS "facilityType", c.status AS "facilityStatus", c."createdAt",
              s.status AS "subscriptionStatus", s.end_date AS "endDate", s.trial_ends_at AS "trialEndsAt", pl.name AS "planName",
              (SELECT COUNT(*) FROM clinic_branch b WHERE b.clinic_id = c.id)::int AS branches,
              (SELECT COUNT(DISTINCT dba.doctor_id) FROM doctor_branch_associations dba JOIN clinic_branch b ON b.id = dba.branch_id
                 WHERE b.clinic_id = c.id AND dba."isActive")::int AS doctors,
              EXISTS (SELECT 1 FROM doctor_branch_associations dba JOIN clinic_branch b ON b.id = dba.branch_id
                 JOIN doctor d ON d.id = dba.doctor_id
                WHERE b.clinic_id = c.id AND dba."isActive" AND d.user_id = co.user_id) AS "ownerIsDoctor",
              (SELECT COUNT(*) FROM clinic_staff cs WHERE cs.clinic_id = c.id AND cs.status = 'ACTIVE')::int AS staff,
              (SELECT COUNT(DISTINCT COALESCE(a.patient_id::text, a.user_id::text)) FROM appointment a WHERE a.clinic_id = c.id)::int AS patients,
              (SELECT COUNT(*) FROM appointment a WHERE a.clinic_id = c.id AND a."createdAt" > now() - interval '30 days')::int AS "appointments30d",
              (SELECT COUNT(*) FROM appointment a WHERE a.clinic_id = c.id
                 AND a."createdAt" BETWEEN now() - interval '60 days' AND now() - interval '30 days')::int AS "appointmentsPrev30d",
              (SELECT COUNT(*) FROM visit v WHERE v.clinic_id = c.id AND v.deleted_at IS NULL AND v.visit_date > now() - interval '30 days')::int AS "visits30d",
              (SELECT COALESCE(SUM(inv.paid_amount),0) FROM billing_invoice inv WHERE inv.clinic_id = c.id AND ${BILLED}
                 AND inv.created_at > now() - interval '30 days') AS "revenue30d"
         FROM clinic c
         JOIN clinic_owner co ON co.id = c.owner_id
         LEFT JOIN clinic_subscription s ON s.clinic_id = c.id
         LEFT JOIN subscription_plan pl ON pl.id = s.plan_id
        WHERE co.user_id = $1 AND ${ROOT}
        ORDER BY c."createdAt"`,
      [userId],
    );
    const rows = facilities.map((f) => ({
      ...f,
      revenue30d: num(f.revenue30d),
      appointmentsDelta: delta(
        num(f.appointments30d),
        num(f.appointmentsPrev30d),
      ),
    }));
    const sum = (k: string) => rows.reduce((a, f) => a + num(f[k]), 0);
    const [payments] = await this.q(
      `SELECT COALESCE(SUM(p.amount_dzd),0) AS paid, COUNT(*)::int AS n
         FROM subscription_payment p JOIN clinic c ON c.id = p.clinic_id JOIN clinic_owner co ON co.id = c.owner_id
        WHERE co.user_id = $1 AND p.status = 'CONFIRMED'`,
      [userId],
    );
    return {
      owner,
      facilities: rows,
      totals: {
        facilities: rows.length,
        branches: sum('branches'),
        doctors: sum('doctors'),
        staff: sum('staff'),
        patients: sum('patients'),
        appointments30d: sum('appointments30d'),
        visits30d: sum('visits30d'),
        revenue30d: sum('revenue30d'),
        subscriptionPaid: num(payments?.paid),
      },
    };
  }

  // ─── Facility activity (360 tabs) ──────────────────────────────────────

  async facilityActivity(clinicId: string, r: Range) {
    const P = [clinicId, r.from, r.to];
    const [daily, byStatus, doctors, [totals]] = await Promise.all([
      this.q(
        `
        WITH days AS (SELECT generate_series(date_trunc('day', $2::timestamptz), date_trunc('day', $3::timestamptz), interval '1 day') AS d)
        SELECT to_char(d.d, 'YYYY-MM-DD') AS day,
          (SELECT COUNT(*) FROM appointment a WHERE a.clinic_id = $1 AND date_trunc('day', a."createdAt") = d.d)::int AS appointments,
          (SELECT COUNT(*) FROM visit v WHERE v.clinic_id = $1 AND v.deleted_at IS NULL AND date_trunc('day', v.visit_date) = d.d)::int AS visits,
          (SELECT COUNT(*) FROM prescription p WHERE p.clinic_id = $1 AND date_trunc('day', p."createdAt") = d.d)::int AS prescriptions,
          (SELECT COUNT(*) FROM queue_ticket t JOIN queue_session qs ON qs.id = t.queue_session_id
             WHERE qs.clinic_id = $1 AND t.status = 'COMPLETED' AND date_trunc('day', t."createdAt") = d.d)::int AS "queueServed"
        FROM days d ORDER BY d.d`,
        P,
      ),
      this.q(
        `SELECT a.status, COUNT(*)::int AS n FROM appointment a
               WHERE a.clinic_id = $1 AND a."createdAt" BETWEEN $2 AND $3 GROUP BY 1`,
        P,
      ),
      this.q(
        `
        SELECT d.id, u."firstName", u."lastName", d.specialization, d.rating, d."ratingCount", d."isVerified",
               u."lastLogin",
               (SELECT COUNT(*) FROM appointment a WHERE a.doctor_id = d.id AND a.clinic_id = $1 AND a."createdAt" BETWEEN $2 AND $3)::int AS appointments,
               (SELECT COUNT(*) FROM appointment a WHERE a.doctor_id = d.id AND a.clinic_id = $1 AND a.status = 'NO_SHOW' AND a."createdAt" BETWEEN $2 AND $3)::int AS "noShows",
               (SELECT COUNT(DISTINCT COALESCE(a.patient_id::text, a.user_id::text)) FROM appointment a WHERE a.doctor_id = d.id AND a.clinic_id = $1)::int AS patients,
               (SELECT COUNT(*) FROM visit v WHERE v.doctor_id = d.id AND v.clinic_id = $1 AND v.deleted_at IS NULL AND v.visit_date BETWEEN $2 AND $3)::int AS visits,
               (SELECT COUNT(*) FROM prescription p WHERE p.doctor_id = d.id AND p.clinic_id = $1 AND p."createdAt" BETWEEN $2 AND $3)::int AS prescriptions
          FROM doctor d JOIN "user" u ON u.id = d.user_id
         WHERE EXISTS (SELECT 1 FROM doctor_branch_associations dba JOIN clinic_branch b ON b.id = dba.branch_id
                        WHERE dba.doctor_id = d.id AND b.clinic_id = $1 AND dba."isActive")
         ORDER BY appointments DESC`,
        P,
      ),
      this.q(
        `
        SELECT
          (SELECT COUNT(*) FROM appointment a WHERE a.clinic_id = $1 AND a."createdAt" BETWEEN $2 AND $3)::int AS appointments,
          (SELECT COUNT(DISTINCT COALESCE(a.patient_id::text, a.user_id::text)) FROM appointment a WHERE a.clinic_id = $1 AND a."createdAt" BETWEEN $2 AND $3)::int AS "patientsSeen",
          (SELECT COUNT(*) FROM visit v WHERE v.clinic_id = $1 AND v.deleted_at IS NULL AND v.visit_date BETWEEN $2 AND $3)::int AS visits,
          (SELECT COUNT(*) FROM prescription p WHERE p.clinic_id = $1 AND p."createdAt" BETWEEN $2 AND $3)::int AS prescriptions,
          (SELECT COUNT(*) FROM ancillary_order o WHERE (o.clinic_id = $1 OR o.destination_clinic_id = $1) AND o.created_at BETWEEN $2 AND $3)::int AS orders,
          (SELECT COUNT(*) FROM queue_ticket t JOIN queue_session qs ON qs.id = t.queue_session_id
             WHERE qs.clinic_id = $1 AND t.status = 'COMPLETED' AND t."createdAt" BETWEEN $2 AND $3)::int AS "queueServed",
          (SELECT ROUND(AVG(EXTRACT(EPOCH FROM (t."calledAt" - t."joinedAt")) / 60)::numeric, 1)
             FROM queue_ticket t JOIN queue_session qs ON qs.id = t.queue_session_id
            WHERE qs.clinic_id = $1 AND t."calledAt" > t."joinedAt" AND t."createdAt" BETWEEN $2 AND $3) AS "avgWaitMin",
          (SELECT COALESCE(SUM(inv.total_amount),0) FROM billing_invoice inv WHERE inv.clinic_id = $1 AND ${BILLED} AND inv.created_at BETWEEN $2 AND $3) AS invoiced,
          (SELECT COALESCE(SUM(inv.paid_amount),0) FROM billing_invoice inv WHERE inv.clinic_id = $1 AND ${BILLED} AND inv.created_at BETWEEN $2 AND $3) AS collected,
          (SELECT COUNT(*) FROM patient p JOIN clinic_branch b ON b.id = p.branch_id WHERE b.clinic_id = $1)::int AS "registeredPatients",
          (SELECT ROUND(AVG(r.rating)::numeric, 2) FROM ratings r JOIN clinic_branch b ON b.id = r.branch_id WHERE b.clinic_id = $1) AS rating`,
        P,
      ),
    ]);
    const t: any = {};
    for (const [k, v] of Object.entries(totals || {}))
      t[k] = v == null ? null : num(v);
    return {
      totals: t,
      daily,
      byStatus: Object.fromEntries(byStatus.map((s) => [s.status, num(s.n)])),
      doctors: doctors.map((d) => ({ ...d, rating: num(d.rating) })),
    };
  }

  async facilityStaff(clinicId: string) {
    return this.q(
      `SELECT cs.id, cs.role, cs.status, cs."createdAt" AS "joinedAt", u.id AS "userId", u."firstName", u."lastName",
              u.email, u."phoneNumber", u."lastLogin", u."isActive", cs.branch_id AS "branchId",
              COALESCE(b.commune, b.wilaya, b.address) AS "branchName"
         FROM clinic_staff cs JOIN "user" u ON u.id = cs.user_id
         LEFT JOIN clinic_branch b ON b.id = cs.branch_id
        WHERE cs.clinic_id = $1 ORDER BY cs.status, u."lastName"`,
      [clinicId],
    );
  }

  /** Patients who booked at this facility. Names + counts only. */
  async facilityPatients(
    clinicId: string,
    params: { search?: string; page?: number; pageSize?: number },
  ) {
    const pg = Math.max(1, Number(params.page) || 1);
    const size = Math.min(100, Math.max(1, Number(params.pageSize) || 20));
    const args: any[] = [clinicId];
    let filter = '';
    if (params.search) {
      args.push(`%${params.search}%`);
      filter = `WHERE (x.name ILIKE $2 OR x.phone ILIKE $2)`;
    }
    const base = `
      FROM (
        SELECT COALESCE(a.patient_id::text, a.user_id::text, a."guestPhone") AS key,
               MAX(a.user_id::text) AS "userId",
               MAX(COALESCE(NULLIF(TRIM(COALESCE(u."firstName",'') || ' ' || COALESCE(u."lastName",'')), ''), a."guestName")) AS name,
               MAX(COALESCE(u."phoneNumber", a."guestPhone")) AS phone,
               COUNT(*)::int AS appointments,
               COUNT(*) FILTER (WHERE a.status = 'COMPLETED')::int AS completed,
               COUNT(*) FILTER (WHERE a.status = 'NO_SHOW')::int AS "noShows",
               MIN(a."createdAt") AS "firstSeen", MAX(a."createdAt") AS "lastSeen"
          FROM appointment a LEFT JOIN "user" u ON u.id = a.user_id
         WHERE a.clinic_id = $1
         GROUP BY 1) x ${filter}`;
    const [items, [{ total }]] = await Promise.all([
      this.q(
        `SELECT * ${base} ORDER BY x."lastSeen" DESC LIMIT ${size} OFFSET ${(pg - 1) * size}`,
        args,
      ),
      this.q(`SELECT COUNT(*)::int AS total ${base}`, args),
    ]);
    return { items, total, page: pg, pageSize: size };
  }

  async facilityAppointments(
    clinicId: string,
    params: {
      status?: string;
      from?: string;
      to?: string;
      page?: number;
      pageSize?: number;
    },
  ) {
    const pg = Math.max(1, Number(params.page) || 1);
    const size = Math.min(100, Math.max(1, Number(params.pageSize) || 20));
    const args: any[] = [clinicId];
    const where = ['a.clinic_id = $1'];
    if (params.status) {
      args.push(params.status);
      where.push(`a.status::text = $${args.length}`);
    }
    if (params.from) {
      args.push(new Date(params.from));
      where.push(`a."createdAt" >= $${args.length}`);
    }
    if (params.to) {
      const to = new Date(params.to);
      to.setHours(23, 59, 59, 999);
      args.push(to);
      where.push(`a."createdAt" <= $${args.length}`);
    }
    const base = `FROM appointment a
      LEFT JOIN appointment_slot s ON s.id = a.slot_id
      LEFT JOIN appointment_day ad ON ad.id = s.appointment_day_id
      LEFT JOIN doctor d ON d.id = a.doctor_id LEFT JOIN "user" du ON du.id = d.user_id
      LEFT JOIN "user" pu ON pu.id = a.user_id
      WHERE ${where.join(' AND ')}`;
    const [items, [{ total }]] = await Promise.all([
      this.q(
        `SELECT a.id, a.status, a."bookingSource", a."appointmentType", a."createdAt", (ad.date + s."startTime") AS "startTime",
                COALESCE(NULLIF(TRIM(COALESCE(pu."firstName",'') || ' ' || COALESCE(pu."lastName",'')), ''), a."guestName") AS "patientName",
                a.user_id AS "userId", du."firstName" AS "doctorFirstName", du."lastName" AS "doctorLastName", d.id AS "doctorId"
           ${base} ORDER BY COALESCE((ad.date + s."startTime")::timestamptz, a."createdAt") DESC LIMIT ${size} OFFSET ${(pg - 1) * size}`,
        args,
      ),
      this.q(`SELECT COUNT(*)::int AS total ${base}`, args),
    ]);
    return { items, total, page: pg, pageSize: size };
  }

  // ─── Doctor 360 ────────────────────────────────────────────────────────

  async doctor(doctorId: string) {
    const [doc] = await this.q(
      `SELECT d.id, d.specialization, d."subSpecializations", d.languages, d.rating, d."ratingCount", d."isVerified",
              d."verifiedAt", d."ordreNumber", d."yearsOfExperience", d."isAvailable", d."createdAt",
              u.id AS "userId", u."firstName", u."lastName", u.email, u."phoneNumber", u."lastLogin", (u.suspended_at IS NULL) AS "isActive"
         FROM doctor d JOIN "user" u ON u.id = d.user_id WHERE d.id = $1`,
      [doctorId],
    );
    if (!doc) throw new NotFoundException('Doctor not found');
    const [facilities, monthly, byStatus, [totals], [slots], reviews] =
      await Promise.all([
        this.q(
          `
        SELECT DISTINCT ON (c.id) c.id, c.name, c.facility_type AS "facilityType", dba."employmentType",
               COALESCE(b.commune, b.wilaya, b.address) AS "branchName",
               (SELECT COUNT(*) FROM appointment a WHERE a.doctor_id = $1 AND a.clinic_id = c.id
                  AND a."createdAt" > now() - interval '30 days')::int AS "appointments30d"
          FROM doctor_branch_associations dba JOIN clinic_branch b ON b.id = dba.branch_id JOIN clinic c ON c.id = b.clinic_id
         WHERE dba.doctor_id = $1 AND dba."isActive" ORDER BY c.id`,
          [doctorId],
        ),
        this.q(
          `
        WITH months AS (SELECT generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month') AS m)
        SELECT to_char(m.m, 'YYYY-MM') AS month,
          (SELECT COUNT(*) FROM appointment a WHERE a.doctor_id = $1 AND date_trunc('month', a."createdAt") = m.m)::int AS appointments,
          (SELECT COUNT(*) FROM visit v WHERE v.doctor_id = $1 AND v.deleted_at IS NULL AND date_trunc('month', v.visit_date) = m.m)::int AS visits,
          (SELECT COUNT(*) FROM prescription p WHERE p.doctor_id = $1 AND date_trunc('month', p."createdAt") = m.m)::int AS prescriptions
        FROM months m ORDER BY m.m`,
          [doctorId],
        ),
        this.q(
          `SELECT a.status, COUNT(*)::int AS n FROM appointment a WHERE a.doctor_id = $1 GROUP BY 1`,
          [doctorId],
        ),
        this.q(
          `
        SELECT
          (SELECT COUNT(*) FROM appointment a WHERE a.doctor_id = $1)::int AS appointments,
          (SELECT COUNT(DISTINCT COALESCE(a.patient_id::text, a.user_id::text)) FROM appointment a WHERE a.doctor_id = $1)::int AS patients,
          (SELECT COUNT(*) FROM visit v WHERE v.doctor_id = $1 AND v.deleted_at IS NULL)::int AS visits,
          (SELECT COUNT(*) FROM prescription p WHERE p.doctor_id = $1)::int AS prescriptions,
          (SELECT COUNT(*) FROM queue_ticket t WHERE t.assigned_doctor_id = $1 AND t.status = 'COMPLETED')::int AS "queueServed",
          (SELECT COUNT(*) FROM video_consultation v WHERE v.doctor_id = $1)::int AS teleconsultations`,
          [doctorId],
        ),
        // Schedule fill rate over the last 30 days of slots
        this.q(
          `
        SELECT COUNT(*)::int AS slots, COUNT(*) FILTER (WHERE s."isBooked")::int AS booked
          FROM appointment_slot s JOIN appointment_day ad ON ad.id = s.appointment_day_id
         WHERE s.doctor_id = $1 AND (ad.date + s."startTime") BETWEEN now() - interval '30 days' AND now()`,
          [doctorId],
        ),
        this.q(
          `
        SELECT r.id, r.rating, r.comment, r."createdAt", r.hidden_at AS "hiddenAt", u."firstName", u."lastName"
          FROM ratings r LEFT JOIN "user" u ON u.id = r."userId"
         WHERE r.doctor_id = $1 ORDER BY r."createdAt" DESC LIMIT 20`,
          [doctorId],
        ),
      ]);
    const t: any = {};
    for (const [k, v] of Object.entries(totals || {})) t[k] = num(v);
    return {
      doctor: { ...doc, rating: num(doc.rating) },
      facilities,
      monthly,
      byStatus: Object.fromEntries(byStatus.map((s) => [s.status, num(s.n)])),
      totals: t,
      fillRate: num(slots?.slots)
        ? Math.round((num(slots.booked) / num(slots.slots)) * 100)
        : null,
      slots30d: { total: num(slots?.slots), booked: num(slots?.booked) },
      reviews,
    };
  }

  // ─── User / patient 360 (metadata only) ────────────────────────────────

  async user(userId: string) {
    const [u] = await this.q(
      `SELECT u.id, u."firstName", u."lastName", u.email, u."phoneNumber", u.role, u."isActive", u.suspended_at AS "suspendedAt", u.suspension_reason AS "suspensionReason", u."isEmailVerified",
              u."isPhoneVerified", u."preferredLanguage", u."lastLogin", u."createdAt", (u.password IS NOT NULL) AS "hasPassword"
         FROM "user" u WHERE u.id = $1`,
      [userId],
    );
    if (!u) throw new NotFoundException('User not found');
    const [
      [patient],
      staffOf,
      ownerOf,
      [doctor],
      appointments,
      facilities,
      [counts],
    ] = await Promise.all([
      this.q(
        `SELECT p.id, p.wilaya, p.gender, p."dateOfBirth", p."createdAt" FROM patient p WHERE p.user_id = $1`,
        [userId],
      ),
      this.q(
        `SELECT cs.role, cs.status, c.id AS "clinicId", c.name, c.facility_type AS "facilityType"
                FROM clinic_staff cs JOIN clinic c ON c.id = cs.clinic_id WHERE cs.user_id = $1`,
        [userId],
      ),
      this.q(
        `SELECT c.id, c.name, c.facility_type AS "facilityType" FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id
               WHERE co.user_id = $1 AND c.deleted_at IS NULL`,
        [userId],
      ),
      this.q(
        `SELECT d.id, d.specialization FROM doctor d WHERE d.user_id = $1`,
        [userId],
      ),
      this.q(
        `
        SELECT a.id, a.status, a."bookingSource", a."createdAt", (ad.date + s."startTime") AS "startTime", c.id AS "clinicId", c.name AS "clinicName",
               du."firstName" AS "doctorFirstName", du."lastName" AS "doctorLastName"
          FROM appointment a LEFT JOIN appointment_slot s ON s.id = a.slot_id
          LEFT JOIN appointment_day ad ON ad.id = s.appointment_day_id
          LEFT JOIN clinic c ON c.id = a.clinic_id
          LEFT JOIN doctor d ON d.id = a.doctor_id LEFT JOIN "user" du ON du.id = d.user_id
         WHERE a.user_id = $1 OR a.patient_id IN (SELECT id FROM patient WHERE user_id = $1)
         ORDER BY COALESCE((ad.date + s."startTime")::timestamptz, a."createdAt") DESC LIMIT 50`,
        [userId],
      ),
      this.q(
        `
        SELECT c.id, c.name, c.facility_type AS "facilityType", COUNT(a.id)::int AS appointments, MAX(a."createdAt") AS "lastVisit"
          FROM appointment a JOIN clinic c ON c.id = a.clinic_id
         WHERE a.user_id = $1 OR a.patient_id IN (SELECT id FROM patient WHERE user_id = $1)
         GROUP BY c.id ORDER BY "lastVisit" DESC`,
        [userId],
      ),
      this.q(
        `
        SELECT
          (SELECT COUNT(*) FROM appointment a WHERE a.user_id = $1 OR a.patient_id IN (SELECT id FROM patient WHERE user_id = $1))::int AS appointments,
          (SELECT COUNT(*) FROM visit v WHERE v.deleted_at IS NULL AND v.patient_id IN (SELECT id FROM patient WHERE user_id = $1))::int AS visits,
          (SELECT COUNT(*) FROM prescription p WHERE p.user_id = $1 OR p.patient_id IN (SELECT id FROM patient WHERE user_id = $1))::int AS prescriptions,
          (SELECT COUNT(*) FROM ancillary_order o WHERE o.patient_id IN (SELECT id FROM patient WHERE user_id = $1))::int AS orders,
          (SELECT COUNT(*) FROM ratings r WHERE r."userId" = $1)::int AS reviews`,
        [userId],
      ),
    ]);
    const c: any = {};
    for (const [k, v] of Object.entries(counts || {})) c[k] = num(v);
    return {
      user: u,
      patient: patient ?? null,
      doctor: doctor ?? null,
      staffOf,
      ownerOf,
      appointments,
      facilities,
      counts: c,
    };
  }
}

type SpecialtyRow = { specialty: string; appointments: number; doctors: number };

/** Top 8 specialties, merged on the catalog key so legacy spellings count together. */
function mergeSpecialties(rows: any[], num: (v: unknown) => number): SpecialtyRow[] {
  const byKey = new Map<string, SpecialtyRow>();
  for (const s of rows) {
    const key = resolveSpecialty(s.specialty) ?? s.specialty;
    const cur = byKey.get(key) ?? { specialty: key, appointments: 0, doctors: 0 };
    cur.appointments += num(s.appointments);
    cur.doctors += num(s.doctors);
    byKey.set(key, cur);
  }
  return [...byKey.values()]
    .sort((a, b) => b.appointments - a.appointments || b.doctors - a.doctors)
    .slice(0, 8);
}
