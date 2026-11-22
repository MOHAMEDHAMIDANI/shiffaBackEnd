import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Statistics of a radiology center over a period: activity, flow (waiting,
 * reporting delay), people (radiologists, referring doctors) and money.
 */
@Injectable()
export class RadiologyAnalyticsService {
  constructor(private readonly dataSource: DataSource) {}

  async overview(clinicId: string, from: string, to: string) {
    if (!DAY_RE.test(from || '') || !DAY_RE.test(to || '')) throw new BadRequestException('from and to must be YYYY-MM-DD');
    if (from > to) throw new BadRequestException('from must be before to');
    const p = [clinicId, from, to];
    // Exams of the center whose day (appointment, arrival or request) is in the period.
    const examDay = `COALESCE(o.checked_in_at, o.scheduled_for, o.created_at)`;
    const inCenter = `o.type = 'RADIOLOGY' AND (o.destination_clinic_id = $1 OR (o.destination_clinic_id IS NULL AND o.clinic_id = $1))
                      AND ${examDay} >= $2::date AND ${examDay} < ($3::date + interval '1 day')`;

    const q = (sql: string) => this.dataSource.query(sql, p);
    const [totals, perDay, perModality, sources, flow, reporting, radiologists, referrers, money, prev] = await Promise.all([
      q(`SELECT COUNT(*)::int AS exams,
                COUNT(*) FILTER (WHERE o.status::text IN ('RESULT_READY','COMPLETED'))::int AS imaged,
                COUNT(*) FILTER (WHERE o.status::text = 'COMPLETED')::int AS reported,
                COUNT(*) FILTER (WHERE o.status::text = 'CANCELLED')::int AS cancelled,
                COUNT(DISTINCT o.patient_id)::int AS patients
         FROM ancillary_order o WHERE ${inCenter}`),
      q(`SELECT to_char(${examDay}, 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
         FROM ancillary_order o WHERE ${inCenter} AND o.status::text <> 'CANCELLED' GROUP BY 1 ORDER BY 1`),
      q(`SELECT COALESCE(d.modality::text, 'OTHER') AS modality, COUNT(*)::int AS count
         FROM ancillary_order o LEFT JOIN radiology_order_detail d ON d.order_id = o.id
         WHERE ${inCenter} AND o.status::text <> 'CANCELLED' GROUP BY 1 ORDER BY count DESC`),
      q(`SELECT CASE
                  WHEN o.online_booked THEN 'online'
                  WHEN o.destination_mode::text = 'SHIFFA_RADIOLOGY' THEN 'referral'
                  WHEN o.destination_mode::text = 'PAPER_REFERRAL' THEN 'paper'
                  ELSE 'desk' END AS source,
                COUNT(*)::int AS count
         FROM ancillary_order o WHERE ${inCenter} AND o.status::text <> 'CANCELLED' GROUP BY 1 ORDER BY count DESC`),
      // Department queue: waiting time and absences.
      q(`SELECT ROUND(AVG(EXTRACT(EPOCH FROM (t."calledAt" - t."joinedAt")) / 60) FILTER (WHERE t."calledAt" IS NOT NULL))::int AS "avgWaitMin",
                COUNT(t.id) FILTER (WHERE t.status::text = 'NO_SHOW')::int AS "noShows",
                COUNT(t.id)::int AS tickets
         FROM queue_session s JOIN queue_ticket t ON t.queue_session_id = s.id
         WHERE s.clinic_id = $1 AND s.owner_type = 'DEPARTMENT' AND s.date >= $2::date AND s.date <= $3::date`),
      // Report delay: images received (study date) to signature.
      q(`SELECT ROUND(AVG(EXTRACT(EPOCH FROM (r.signed_at - COALESCE(r.study_date, r.created_at))) / 3600)::numeric, 1)::float AS "avgReportHours",
                COUNT(*) FILTER (WHERE r.is_critical)::int AS critical
         FROM radiology_result r JOIN ancillary_order o ON o.id = r.order_id
         WHERE ${inCenter} AND r.parent_result_id IS NULL AND r.signed_at IS NOT NULL`),
      q(`SELECT doc.id, u."firstName" AS "firstName", u."lastName" AS "lastName", COUNT(*)::int AS signed,
                ROUND(AVG(EXTRACT(EPOCH FROM (r.signed_at - COALESCE(r.study_date, r.created_at))) / 3600)::numeric, 1)::float AS "avgHours"
         FROM radiology_result r
         JOIN ancillary_order o ON o.id = r.order_id
         JOIN doctor doc ON doc.id = r.signed_by_doctor_id
         JOIN "user" u ON u.id = doc.user_id
         WHERE ${inCenter} AND r.parent_result_id IS NULL AND r.signed_at IS NOT NULL
         GROUP BY doc.id, u."firstName", u."lastName" ORDER BY signed DESC LIMIT 10`),
      q(`SELECT COALESCE(NULLIF(trim(o.external_referring_doctor_name), ''), trim(concat(u."firstName", ' ', u."lastName"))) AS name,
                COUNT(*)::int AS count
         FROM ancillary_order o LEFT JOIN "user" u ON u.id = o.requester_id AND o.destination_mode::text = 'SHIFFA_RADIOLOGY'
         WHERE ${inCenter} AND o.status::text <> 'CANCELLED'
           AND (o.external_referring_doctor_name IS NOT NULL OR o.destination_mode::text = 'SHIFFA_RADIOLOGY')
         GROUP BY 1 HAVING COALESCE(NULLIF(trim(o.external_referring_doctor_name), ''), trim(concat(u."firstName", ' ', u."lastName"))) <> ''
         ORDER BY count DESC LIMIT 10`),
      q(`SELECT COALESCE(SUM(i.total_amount), 0)::float AS billed, COALESCE(SUM(i.paid_amount), 0)::float AS collected,
                COALESCE(SUM(i.insurance_coverage), 0)::float AS covered
         FROM billing_invoice i
         WHERE i.clinic_id = $1 AND i.order_id IS NOT NULL AND i.deleted_at IS NULL AND i.status::text <> 'CANCELLED'
           AND i.created_at >= $2::date AND i.created_at < ($3::date + interval '1 day')`),
      // Same length period just before, for comparisons.
      this.dataSource.query(
        `SELECT COUNT(*)::int AS exams FROM ancillary_order o
         WHERE o.type = 'RADIOLOGY' AND (o.destination_clinic_id = $1 OR (o.destination_clinic_id IS NULL AND o.clinic_id = $1))
           AND o.status::text <> 'CANCELLED'
           AND ${examDay} >= ($2::date - ($3::date - $2::date + 1)) AND ${examDay} < $2::date`,
        p,
      ),
    ]);

    return {
      from, to,
      totals: { ...totals[0], ...flow[0], ...reporting[0], ...money[0], previousExams: prev[0]?.exams ?? 0 },
      perDay, perModality, sources, radiologists, referrers,
    };
  }
}
