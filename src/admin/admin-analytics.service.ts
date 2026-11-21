import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

const num = (v: any) => (v == null ? 0 : Number(v));

/** Top-level facilities: not internal departments, not deleted. */
const ROOT_CLINIC = `c.parent_clinic_id IS NULL AND c.deleted_at IS NULL`;

/**
 * Platform-wide KPIs for the admin dashboard. Raw SQL on purpose: these are
 * cross-tenant aggregates, cheaper as a handful of grouped queries than as
 * entity loads.
 */
@Injectable()
export class AdminAnalyticsService {
  constructor(private readonly dataSource: DataSource) {}

  private q<T = any>(sql: string, params: any[] = []): Promise<T[]> {
    return this.dataSource.query(sql, params);
  }

  async getKpis(fromStr?: string, toStr?: string) {
    const to = toStr ? new Date(toStr) : new Date();
    if (toStr && /^\d{4}-\d{2}-\d{2}$/.test(toStr))
      to.setHours(23, 59, 59, 999);
    const from = fromStr
      ? new Date(fromStr)
      : new Date(to.getFullYear(), to.getMonth(), 1);

    const [
      facilitiesByType,
      subsByStatus,
      [counts],
      [rangeCounts],
      apptByStatus,
      [revenue],
      [pending],
      monthly,
      topFacilities,
      byWilaya,
    ] = await Promise.all([
      this.q(
        `SELECT c.facility_type AS type, COUNT(*)::int AS n FROM clinic c WHERE ${ROOT_CLINIC} GROUP BY 1`,
      ),
      this.q(
        `SELECT s.status, COUNT(*)::int AS n
           FROM clinic_subscription s JOIN clinic c ON c.id = s.clinic_id
          WHERE ${ROOT_CLINIC} GROUP BY 1`,
      ),
      this.q(`
        SELECT
          (SELECT COUNT(*) FROM "user" u WHERE u.role IN ('CLINIC_OWNER','PHARMACY_OWNER','LAB_OWNER','RADIOLOGY_OWNER','HOSPITAL_OWNER'))::int AS owners,
          (SELECT COUNT(*) FROM doctor)::int AS doctors,
          (SELECT COUNT(*) FROM doctor WHERE "isVerified" = true)::int AS "verifiedDoctors",
          (SELECT COUNT(*) FROM patient)::int AS patients,
          (SELECT COUNT(*) FROM clinic_staff WHERE status = 'ACTIVE')::int AS staff,
          (SELECT COUNT(*) FROM clinic_branch)::int AS branches,
          (SELECT COUNT(*) FROM "user")::int AS users`),
      this.q(
        `SELECT
          (SELECT COUNT(*) FROM clinic c WHERE ${ROOT_CLINIC} AND c."createdAt" BETWEEN $1 AND $2)::int AS "newFacilities",
          (SELECT COUNT(*) FROM patient p WHERE p."createdAt" BETWEEN $1 AND $2)::int AS "newPatients",
          (SELECT COUNT(*) FROM doctor d WHERE d."createdAt" BETWEEN $1 AND $2)::int AS "newDoctors",
          (SELECT COUNT(*) FROM appointment a WHERE a."createdAt" BETWEEN $1 AND $2)::int AS appointments`,
        [from, to],
      ),
      this.q(
        `SELECT a.status, COUNT(*)::int AS n FROM appointment a
          WHERE a."createdAt" BETWEEN $1 AND $2 GROUP BY 1`,
        [from, to],
      ),
      this.q(
        `SELECT
          (SELECT COALESCE(SUM(p.amount_dzd),0) FROM subscription_payment p
            WHERE p.status = 'CONFIRMED' AND p.confirmed_at BETWEEN $1 AND $2) AS collected,
          (SELECT COALESCE(SUM(COALESCE(o.yearly_price_dzd, pl.yearly_price_dzd)),0)
             FROM clinic_subscription s
             JOIN clinic c ON c.id = s.clinic_id
             JOIN subscription_plan pl ON pl.id = s.plan_id
             LEFT JOIN clinic_plan_override o ON o.clinic_id = s.clinic_id AND o.plan_id = s.plan_id
            WHERE ${ROOT_CLINIC} AND s.status = 'ACTIVE') AS arr`,
        [from, to],
      ),
      this.q(`
        SELECT
          (SELECT COUNT(*) FROM clinic_applications WHERE status = 'PENDING')::int AS applications,
          (SELECT COUNT(*) FROM subscription_payment WHERE status = 'PENDING')::int AS renewals,
          (SELECT COUNT(*) FROM clinic_subscription s JOIN clinic c ON c.id = s.clinic_id
            WHERE ${ROOT_CLINIC} AND (
              (s.status = 'ACTIVE' AND s.end_date BETWEEN now() AND now() + interval '30 days')
              OR (s.status = 'TRIAL' AND s.trial_ends_at BETWEEN now() AND now() + interval '30 days')
            ))::int AS "expiringSoon",
          (SELECT COUNT(*) FROM clinic_subscription s JOIN clinic c ON c.id = s.clinic_id
            WHERE ${ROOT_CLINIC} AND s.status IN ('GRACE','EXPIRED'))::int AS "needsRenewal"`),
      this.q(`
        WITH months AS (
          SELECT generate_series(date_trunc('month', now()) - interval '11 months',
                                 date_trunc('month', now()), interval '1 month') AS m
        )
        SELECT to_char(m.m, 'YYYY-MM') AS month,
          (SELECT COUNT(*) FROM clinic c WHERE ${ROOT_CLINIC}
             AND date_trunc('month', c."createdAt") = m.m)::int AS "newFacilities",
          (SELECT COUNT(*) FROM appointment a
             WHERE date_trunc('month', a."createdAt") = m.m)::int AS appointments,
          (SELECT COUNT(*) FROM patient p
             WHERE date_trunc('month', p."createdAt") = m.m)::int AS "newPatients",
          (SELECT COALESCE(SUM(sp.amount_dzd),0) FROM subscription_payment sp
             WHERE sp.status = 'CONFIRMED' AND date_trunc('month', sp.confirmed_at) = m.m) AS revenue
        FROM months m ORDER BY m.m`),
      this.q(
        `SELECT c.id, c.name, c.facility_type AS "facilityType", COUNT(a.id)::int AS appointments
           FROM clinic c
           JOIN appointment a ON a.clinic_id = c.id AND a."createdAt" BETWEEN $1 AND $2
          WHERE ${ROOT_CLINIC}
          GROUP BY c.id ORDER BY appointments DESC LIMIT 5`,
        [from, to],
      ),
      this.q(
        `SELECT COALESCE(NULLIF(b.wilaya,''), '—') AS wilaya, COUNT(DISTINCT c.id)::int AS n
           FROM clinic c JOIN clinic_branch b ON b.clinic_id = c.id
          WHERE ${ROOT_CLINIC} GROUP BY 1 ORDER BY n DESC LIMIT 10`,
      ),
    ]);

    const toMap = (rows: any[], key: string) =>
      Object.fromEntries(rows.map((r) => [r[key], num(r.n)]));
    const byType = toMap(facilitiesByType, 'type');
    const arr = num(revenue.arr);

    return {
      range: { from, to },
      facilities: {
        total: Object.values(byType).reduce(
          (a: number, b: any) => a + Number(b),
          0,
        ),
        byType,
        bySubscriptionStatus: toMap(subsByStatus, 'status'),
        newInRange: num(rangeCounts.newFacilities),
        byWilaya: byWilaya.map((r) => ({ wilaya: r.wilaya, count: num(r.n) })),
      },
      people: {
        owners: num(counts.owners),
        doctors: num(counts.doctors),
        verifiedDoctors: num(counts.verifiedDoctors),
        patients: num(counts.patients),
        staff: num(counts.staff),
        users: num(counts.users),
        branches: num(counts.branches),
        newPatientsInRange: num(rangeCounts.newPatients),
        newDoctorsInRange: num(rangeCounts.newDoctors),
      },
      appointments: {
        inRange: num(rangeCounts.appointments),
        byStatus: toMap(apptByStatus, 'status'),
      },
      revenue: {
        collectedInRange: num(revenue.collected),
        arr,
        mrr: Math.round(arr / 12),
      },
      pending: {
        applications: num(pending.applications),
        renewals: num(pending.renewals),
        expiringSoon: num(pending.expiringSoon),
        needsRenewal: num(pending.needsRenewal),
      },
      monthly: monthly.map((r) => ({
        month: r.month,
        newFacilities: num(r.newFacilities),
        appointments: num(r.appointments),
        newPatients: num(r.newPatients),
        revenue: num(r.revenue),
      })),
      topFacilities: topFacilities.map((r) => ({
        ...r,
        appointments: num(r.appointments),
      })),
    };
  }

  /** Badge counts for the admin nav — cheap, polled. */
  async getBadges() {
    const [row] = await this.q(`
      SELECT
        (SELECT COUNT(*) FROM clinic_applications WHERE status = 'PENDING')::int AS applications,
        (SELECT COUNT(*) FROM subscription_payment WHERE status = 'PENDING')::int AS renewals`);
    return {
      applications: num(row?.applications),
      renewals: num(row?.renewals),
    };
  }
}
