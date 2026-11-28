import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { LabScope } from './lab-scope.service';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Lab analytics (phase B3): activity, turnaround time per section, tube
 * rejections, critical values and revenue over a period, for the lab and
 * branch selected.
 */
@Injectable()
export class LabAnalyticsService {
  constructor(private readonly dataSource: DataSource) {}

  async overview(scope: LabScope, from: string, to: string) {
    if (!DAY.test(from) || !DAY.test(to)) throw new BadRequestException('from / to must be YYYY-MM-DD');
    const p = [scope.clinicId, scope.branchId, from, to];
    const branch = `(o.destination_branch_id IS NULL OR $2::uuid IS NULL OR o.destination_branch_id = $2::uuid)`;
    const period = `o.created_at >= $3::date AND o.created_at < ($4::date + 1)`;

    const [totals] = await this.dataSource.query(
      `SELECT count(*)::int AS requests,
              count(*) FILTER (WHERE o.destination_mode::text = 'INTERNAL')::int AS "walkIns",
              count(*) FILTER (WHERE o.destination_mode::text <> 'INTERNAL')::int AS "fromDoctors",
              count(*) FILTER (WHERE o.status::text IN ('RESULT_READY', 'COMPLETED'))::int AS completed
         FROM ancillary_order o
        WHERE o.type = 'LAB' AND o.destination_clinic_id = $1 AND ${branch} AND ${period}`,
      p,
    );
    const [{ tests }] = await this.dataSource.query(
      `SELECT count(*)::int AS tests FROM lab_order_item i JOIN ancillary_order o ON o.id = i.order_id
        WHERE o.type = 'LAB' AND o.destination_clinic_id = $1 AND ${branch} AND ${period} AND i.status <> 'CANCELLED'`,
      p,
    );
    totals.tests = tests;
    const perDay = await this.dataSource.query(
      `SELECT o.created_at::date::text AS day, count(*)::int AS requests
         FROM ancillary_order o
        WHERE o.type = 'LAB' AND o.destination_clinic_id = $1 AND ${branch} AND ${period}
        GROUP BY 1 ORDER BY 1`,
      p,
    );
    // Turnaround: request received (first tube collected) → biological validation.
    const tat = await this.dataSource.query(
      `SELECT t.section,
              count(*)::int AS tests,
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (v.bio_validated_at - s.collected_at)) / 3600)::numeric, 1) AS "medianHours",
              round(percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM (v.bio_validated_at - s.collected_at)) / 3600)::numeric, 1) AS "p90Hours"
         FROM lab_result_value v
         JOIN lab_order_item i ON i.id = v.order_item_id
         JOIN lab_test t ON t.id = i.test_id
         JOIN lab_specimen s ON s.id = i.specimen_id
         JOIN ancillary_order o ON o.id = i.order_id
        WHERE o.destination_clinic_id = $1 AND ${branch} AND ${period}
          AND v.bio_validated_at IS NOT NULL AND s.collected_at IS NOT NULL
        GROUP BY t.section ORDER BY t.section`,
      p,
    );
    const [tubes] = await this.dataSource.query(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE s.status = 'REJECTED')::int AS rejected
         FROM lab_specimen s JOIN ancillary_order o ON o.id = s.order_id
        WHERE s.clinic_id = $1 AND ${branch} AND ${period}`,
      p,
    );
    const rejectReasons = await this.dataSource.query(
      `SELECT s.rejection_reason AS reason, count(*)::int AS n
         FROM lab_specimen s JOIN ancillary_order o ON o.id = s.order_id
        WHERE s.clinic_id = $1 AND ${branch} AND ${period} AND s.status = 'REJECTED'
        GROUP BY 1 ORDER BY 2 DESC LIMIT 8`,
      p,
    );
    const [critical] = await this.dataSource.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE v.critical_acked_at IS NOT NULL)::int AS acknowledged,
              round(percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (v.critical_acked_at - v.critical_notified_at)) / 60)::numeric, 0) AS "medianAckMinutes"
         FROM lab_result_value v
         JOIN lab_order_item i ON i.id = v.order_item_id
         JOIN ancillary_order o ON o.id = i.order_id
        WHERE o.destination_clinic_id = $1 AND ${branch} AND ${period} AND v.critical_notified_at IS NOT NULL`,
      p,
    );
    const topTests = await this.dataSource.query(
      `SELECT COALESCE(lp.name_fr, t.name_fr) AS name, count(DISTINCT i.order_id)::int AS n
         FROM lab_order_item i
         JOIN lab_test t ON t.id = i.test_id
         LEFT JOIN lab_panel lp ON lp.id = i.panel_id
         JOIN ancillary_order o ON o.id = i.order_id
        WHERE o.destination_clinic_id = $1 AND ${branch} AND ${period} AND i.status <> 'CANCELLED'
        GROUP BY 1 ORDER BY 2 DESC LIMIT 10`,
      p,
    );
    const [revenue] = await this.dataSource
      .query(
        `SELECT COALESCE(sum(b.total_amount), 0)::numeric AS invoiced,
                COALESCE(sum(b.paid_amount), 0)::numeric AS paid,
                COALESCE(sum(b.insurance_coverage), 0)::numeric AS conventions
           FROM billing_invoice b JOIN ancillary_order o ON o.id = b.order_id
          WHERE o.type = 'LAB' AND o.destination_clinic_id = $1 AND ${branch} AND ${period}
            AND b.status <> 'CANCELLED' AND b.deleted_at IS NULL`,
        p,
      )
      .catch(() => [{ invoiced: 0, paid: 0, conventions: 0 }]);
    return {
      totals,
      perDay,
      tat,
      tubes: { ...tubes, rejectionRate: tubes.total ? Math.round((tubes.rejected / tubes.total) * 1000) / 10 : 0, reasons: rejectReasons },
      critical,
      topTests,
      revenue: { invoiced: Number(revenue.invoiced), paid: Number(revenue.paid), conventions: Number(revenue.conventions) },
    };
  }
}
