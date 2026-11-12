import { Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DataSource } from 'typeorm';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { Period, abcClassify, deltaPct, previousPeriod, resolvePeriod, round2 } from './analytics-math';

/**
 * Net sale lines of a period: returned quantities removed, VAT extracted from
 * TTC prices, cost at the lot's purchase price. Every revenue / margin figure
 * comes from here so the numbers agree across the dashboard and reports.
 * Params: $1 clinic, $2 from (date), $3 to (date, inclusive).
 */
const NET_LINES = `
  net AS (
    SELECT s.id AS sale_id, s.created_at, s.type, s.sold_by_id, s.patient_id, s.customer_account_id, s.dispense_id,
           i.product_id,
           (i.qty - i.qty_returned) AS qty,
           i.line_total * (i.qty - i.qty_returned)::numeric / NULLIF(i.qty, 0) AS revenue,
           i.unit_cost * (i.qty - i.qty_returned) AS cost,
           (i.line_total * (i.qty - i.qty_returned)::numeric / NULLIF(i.qty, 0)) * i.tva_rate / (100 + i.tva_rate) AS tva
      FROM pharmacy_sale s
      JOIN pharmacy_sale_item i ON i.sale_id = s.id
     WHERE s.clinic_id = $1 AND s.status <> 'VOIDED' AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR s.branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid)
       AND s.created_at >= $2::date AND s.created_at < ($3::date + 1)
  )`;

interface Totals {
  revenue: number;
  margin: number;
  marginPct: number | null;
  sales: number;
  basket: number;
}

/** Statistics for the owner (plan step 16). */
@Injectable()
export class PharmacyAnalyticsService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Branch scoping: queries read the active branch from the transaction-local
   * setting app.branch_id (empty = whole pharmacy). The branch travels with the
   * request through AsyncLocalStorage (see forBranch, used by the controller).
   */
  private readonly branchScope = new AsyncLocalStorage<{ branchId: string | null }>();

  forBranch<T>(branchId: string | null, fn: () => Promise<T>): Promise<T> {
    return this.branchScope.run({ branchId }, fn);
  }

  private q<T = any>(sql: string, params: unknown[]): Promise<T[]> {
    const branchId = this.branchScope.getStore()?.branchId ?? null;
    if (!branchId) return this.dataSource.query(sql, params);
    return this.dataSource.transaction(async (m) => {
      await m.query(`SELECT set_config('app.branch_id', $1, true)`, [branchId]);
      return m.query(sql, params);
    });
  }

  private async totals(clinicId: string, p: Period): Promise<Totals> {
    const [r] = await this.q(
      `WITH ${NET_LINES}
       SELECT COALESCE(SUM(revenue), 0) AS revenue, COALESCE(SUM(revenue - tva - cost), 0) AS margin,
              COALESCE(SUM(revenue - tva), 0) AS revenue_ht, COUNT(DISTINCT sale_id) FILTER (WHERE qty > 0) AS sales
         FROM net`,
      [clinicId, p.from, p.to],
    );
    const revenue = round2(r?.revenue);
    const sales = Number(r?.sales ?? 0);
    const revenueHt = Number(r?.revenue_ht ?? 0);
    return {
      revenue,
      margin: round2(r?.margin),
      marginPct: revenueHt ? Math.round((Number(r.margin) / revenueHt) * 1000) / 10 : null,
      sales,
      basket: sales ? round2(revenue / sales) : 0,
    };
  }

  private withDelta(cur: Totals, prev: Totals) {
    return {
      ...cur,
      delta: {
        revenue: deltaPct(cur.revenue, prev.revenue),
        margin: deltaPct(cur.margin, prev.margin),
        sales: deltaPct(cur.sales, prev.sales),
        basket: deltaPct(cur.basket, prev.basket),
      },
    };
  }

  // ── Dashboard ──────────────────────────────────────────────────────────

  async dashboard(ctx: PharmacyContext) {
    const c = ctx.clinicId;
    const now = new Date();
    const todayIso = resolvePeriod(undefined, undefined, now).to;
    const today: Period = { from: todayIso, to: todayIso };
    const yesterday = previousPeriod(today);
    const month = resolvePeriod(undefined, undefined, now);
    const prevMonth = previousPeriod(month);

    const [tToday, tYesterday, tMonth, tPrevMonth] = await Promise.all([
      this.totals(c, today),
      this.totals(c, yesterday),
      this.totals(c, month),
      this.totals(c, prevMonth),
    ]);

    const [counts] = await this.q(
      `SELECT
         (SELECT COUNT(*) FROM pharmacy_dispense WHERE clinic_id = $1 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) AND created_at >= CURRENT_DATE)::int AS rx_today,
         (SELECT COUNT(*) FROM pharmacy_dispense WHERE clinic_id = $1 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) AND created_at >= date_trunc('month', CURRENT_DATE))::int AS rx_month,
         (SELECT COUNT(*) FROM pharmacy_rx_request WHERE clinic_id = $1 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) AND status = 'SENT')::int AS requests_new,
         (SELECT COUNT(*) FROM pharmacy_rx_request WHERE clinic_id = $1 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) AND status IN ('ACCEPTED', 'PREPARING', 'READY'))::int AS requests_open,
         (SELECT COALESCE(SUM(payer_total), 0) FROM pharmacy_sale WHERE clinic_id = $1 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) AND status <> 'VOIDED' AND chifa_claim_status IN ('UNCLAIMED', 'IN_CLAIM')) AS chifa_receivable,
         (SELECT COALESCE(SUM(balance), 0) FROM pharmacy_customer_account WHERE clinic_id = $1 AND balance > 0) AS credit_receivable,
         (SELECT COUNT(*) FROM pharmacy_product pr LEFT JOIN pharmacy_branch_stock bs ON bs.product_id = pr.id AND bs.branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid WHERE pr.clinic_id = $1 AND pr.deleted_at IS NULL AND pr.status = 'ACTIVE' AND (CASE WHEN NULLIF(current_setting('app.branch_id', true), '') IS NULL THEN pr.stock_status ELSE COALESCE(bs.stock_status, 'OUT_OF_STOCK') END) = 'LOW_STOCK')::int AS low,
         (SELECT COUNT(*) FROM pharmacy_product pr LEFT JOIN pharmacy_branch_stock bs ON bs.product_id = pr.id AND bs.branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid WHERE pr.clinic_id = $1 AND pr.deleted_at IS NULL AND pr.status = 'ACTIVE' AND (CASE WHEN NULLIF(current_setting('app.branch_id', true), '') IS NULL THEN pr.stock_status ELSE COALESCE(bs.stock_status, 'OUT_OF_STOCK') END) = 'OUT_OF_STOCK')::int AS out_of_stock`,
      [c],
    );
    const [stock] = await this.q(
      `SELECT COALESCE(SUM(l.quantity * l.purchase_price), 0) AS at_cost,
              COALESCE(SUM(l.quantity * p.sale_price), 0) AS at_sale,
              COUNT(*) FILTER (WHERE l.expiry_date >= CURRENT_DATE AND l.expiry_date <= CURRENT_DATE + COALESCE(s.expiry_alert_days, 90))::int AS expiring,
              COUNT(*) FILTER (WHERE l.expiry_date < CURRENT_DATE)::int AS expired
         FROM pharmacy_lot l
         JOIN pharmacy_product p ON p.id = l.product_id
         LEFT JOIN pharmacy_settings s ON s.clinic_id = l.clinic_id
        WHERE l.clinic_id = $1 AND l.deleted_at IS NULL AND l.quantity > 0`,
      [c],
    );
    const [session] = await this.q(
      `SELECT s.id, s.opened_at, r.name AS register FROM pharmacy_cash_session s
         LEFT JOIN pharmacy_cash_register r ON r.id = s.register_id
        WHERE s.clinic_id = $1 AND s.opened_by_id = $2 AND s.status = 'OPEN' LIMIT 1`,
      [c, ctx.userId],
    );
    const series = await this.q(
      `WITH ${NET_LINES}
       SELECT d::date AS day, COALESCE(SUM(n.revenue), 0) AS revenue
         FROM generate_series($2::date, $3::date, INTERVAL '1 day') d
         LEFT JOIN net n ON n.created_at::date = d::date
        GROUP BY d ORDER BY d`,
      [c, isoDaysAgo(29), todayIso],
    );
    const recent = await this.q(
      `SELECT s.id, s.number, s.type, s.total, s.created_at AS "createdAt", s.status, s.customer_name AS "customerName"
         FROM pharmacy_sale s WHERE s.clinic_id = $1 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR s.branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) ORDER BY s.created_at DESC LIMIT 8`,
      [c],
    );
    const pendingRequests = await this.q(
      `SELECT id, number, fulfillment_mode AS "fulfillmentMode", created_at AS "createdAt", expires_at AS "expiresAt"
         FROM pharmacy_rx_request WHERE clinic_id = $1 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) AND status = 'SENT' ORDER BY created_at ASC LIMIT 5`,
      [c],
    );

    return {
      today: this.withDelta(tToday, tYesterday),
      month: this.withDelta(tMonth, tPrevMonth),
      prescriptions: { today: counts.rx_today, month: counts.rx_month },
      requests: { new: counts.requests_new, open: counts.requests_open },
      receivables: { chifa: round2(counts.chifa_receivable), credit: round2(counts.credit_receivable) },
      stock: {
        valueAtCost: round2(stock.at_cost),
        valueAtSale: round2(stock.at_sale),
        low: counts.low,
        out: counts.out_of_stock,
        expiring: stock.expiring,
        expired: stock.expired,
      },
      cashSession: session ? { id: session.id, openedAt: session.opened_at, register: session.register } : null,
      last30Days: series.map((r) => ({ day: r.day, revenue: round2(r.revenue) })),
      paymentMix: await this.paymentMix(ctx, month),
      recentSales: recent.map((r) => ({ ...r, total: round2(r.total) })),
      pendingRequests,
    };
  }

  // ── Sales ──────────────────────────────────────────────────────────────

  async summary(ctx: PharmacyContext, from?: string, to?: string) {
    const p = resolvePeriod(from, to);
    const [cur, prev] = await Promise.all([this.totals(ctx.clinicId, p), this.totals(ctx.clinicId, previousPeriod(p))]);
    return { period: p, previous: previousPeriod(p), ...this.withDelta(cur, prev) };
  }

  async salesOverTime(ctx: PharmacyContext, from?: string, to?: string, granularity: 'day' | 'week' | 'month' = 'day') {
    const p = resolvePeriod(from, to);
    const unit = granularity === 'month' ? 'month' : granularity === 'week' ? 'week' : 'day';
    const rows = await this.q(
      `WITH ${NET_LINES}
       SELECT date_trunc('${unit}', created_at)::date AS bucket, type,
              SUM(revenue) AS revenue, SUM(revenue - tva - cost) AS margin, COUNT(DISTINCT sale_id) AS sales
         FROM net GROUP BY 1, 2 ORDER BY 1`,
      [ctx.clinicId, p.from, p.to],
    );
    const buckets = new Map<string, { bucket: string; revenue: number; margin: number; sales: number; byType: Record<string, number> }>();
    for (const r of rows) {
      const key = String(r.bucket instanceof Date ? r.bucket.toISOString().slice(0, 10) : r.bucket).slice(0, 10);
      const b = buckets.get(key) ?? { bucket: key, revenue: 0, margin: 0, sales: 0, byType: {} };
      b.revenue = round2(b.revenue + Number(r.revenue));
      b.margin = round2(b.margin + Number(r.margin));
      b.sales += Number(r.sales);
      b.byType[r.type] = round2(Number(r.revenue));
      buckets.set(key, b);
    }
    return { period: p, granularity: unit, series: [...buckets.values()] };
  }

  async paymentMix(ctx: PharmacyContext, period?: Period | { from?: string; to?: string }) {
    const p = resolvePeriod(period?.from, period?.to);
    const rows = await this.q(
      `SELECT pay.method, SUM(pay.amount) AS amount, COUNT(*)::int AS count
         FROM pharmacy_sale_payment pay JOIN pharmacy_sale s ON s.id = pay.sale_id
        WHERE s.clinic_id = $1 AND s.status <> 'VOIDED' AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR s.branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) AND s.created_at >= $2::date AND s.created_at < ($3::date + 1)
        GROUP BY pay.method ORDER BY 2 DESC`,
      [ctx.clinicId, p.from, p.to],
    );
    return rows.map((r) => ({ method: r.method, amount: round2(r.amount), count: r.count }));
  }

  async topProducts(ctx: PharmacyContext, from?: string, to?: string, by: 'revenue' | 'qty' | 'margin' = 'revenue', limit = 20) {
    const p = resolvePeriod(from, to);
    const order = by === 'qty' ? 'qty' : by === 'margin' ? 'margin' : 'revenue';
    const rows = await this.q(
      `WITH ${NET_LINES}
       SELECT n.product_id AS "productId", pr.name, pr.family, SUM(n.qty)::int AS qty, SUM(n.revenue) AS revenue, SUM(n.revenue - n.tva - n.cost) AS margin
         FROM net n JOIN pharmacy_product pr ON pr.id = n.product_id
        GROUP BY n.product_id, pr.name, pr.family
        ORDER BY ${order} DESC NULLS LAST LIMIT $4`,
      [ctx.clinicId, p.from, p.to, Math.min(100, Math.max(1, limit))],
    );
    return rows.map((r) => ({ ...r, revenue: round2(r.revenue), margin: round2(r.margin) }));
  }

  async abc(ctx: PharmacyContext, from?: string, to?: string) {
    const p = resolvePeriod(from, to);
    const rows = await this.q(
      `WITH ${NET_LINES}
       SELECT n.product_id AS "productId", pr.name, SUM(n.qty)::int AS qty, SUM(n.revenue) AS revenue
         FROM net n JOIN pharmacy_product pr ON pr.id = n.product_id
        GROUP BY n.product_id, pr.name`,
      [ctx.clinicId, p.from, p.to],
    );
    const classified = abcClassify(rows.map((r) => ({ ...r, revenue: round2(r.revenue) })));
    const summary = (['A', 'B', 'C'] as const).map((k) => {
      const items = classified.filter((r) => r.abc === k);
      return { class: k, products: items.length, revenue: round2(items.reduce((s, r) => s + r.revenue, 0)) };
    });
    return { period: p, summary, items: classified.slice(0, 500) };
  }

  async families(ctx: PharmacyContext, from?: string, to?: string) {
    const p = resolvePeriod(from, to);
    const rows = await this.q(
      `WITH ${NET_LINES}
       SELECT pr.family, SUM(n.revenue) AS revenue, SUM(n.revenue - n.tva - n.cost) AS margin, SUM(n.qty)::int AS qty
         FROM net n JOIN pharmacy_product pr ON pr.id = n.product_id
        GROUP BY pr.family ORDER BY 2 DESC`,
      [ctx.clinicId, p.from, p.to],
    );
    return rows.map((r) => ({ family: r.family, revenue: round2(r.revenue), margin: round2(r.margin), qty: r.qty }));
  }

  /** Sales by weekday (0 = Sunday) × hour, for staffing. */
  async hourlyHeatmap(ctx: PharmacyContext, from?: string, to?: string) {
    const p = resolvePeriod(from, to);
    const rows = await this.q(
      `SELECT EXTRACT(DOW FROM created_at)::int AS weekday, EXTRACT(HOUR FROM created_at)::int AS hour, COUNT(*)::int AS sales, SUM(total) AS revenue
         FROM pharmacy_sale
        WHERE clinic_id = $1 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) AND status <> 'VOIDED' AND created_at >= $2::date AND created_at < ($3::date + 1)
        GROUP BY 1, 2`,
      [ctx.clinicId, p.from, p.to],
    );
    return rows.map((r) => ({ weekday: r.weekday, hour: r.hour, sales: r.sales, revenue: round2(r.revenue) }));
  }

  // ── Team / suppliers ───────────────────────────────────────────────────

  async staff(ctx: PharmacyContext, from?: string, to?: string) {
    const p = resolvePeriod(from, to);
    const rows = await this.q(
      `WITH ${NET_LINES},
       per_user AS (
         SELECT sold_by_id, SUM(revenue) AS revenue, COUNT(DISTINCT sale_id) AS sales,
                COUNT(DISTINCT sale_id) FILTER (WHERE type <> 'COUNTER') AS prescriptions
           FROM net GROUP BY sold_by_id
       ),
       voids AS (
         SELECT voided_by_id AS user_id, COUNT(*) AS voids FROM pharmacy_sale
          WHERE clinic_id = $1 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) AND status = 'VOIDED' AND voided_at >= $2::date AND voided_at < ($3::date + 1) GROUP BY 1
       ),
       cash AS (
         SELECT opened_by_id AS user_id, COALESCE(SUM(variance), 0) AS variance, COUNT(*) AS sessions FROM pharmacy_cash_session
          WHERE clinic_id = $1 AND status = 'CLOSED' AND closed_at >= $2::date AND closed_at < ($3::date + 1) GROUP BY 1
       )
       SELECT u.id AS "userId", TRIM(CONCAT(u."firstName", ' ', u."lastName")) AS name,
              COALESCE(pu.revenue, 0) AS revenue, COALESCE(pu.sales, 0)::int AS sales, COALESCE(pu.prescriptions, 0)::int AS prescriptions,
              COALESCE(v.voids, 0)::int AS voids, COALESCE(c.variance, 0) AS "cashVariance", COALESCE(c.sessions, 0)::int AS sessions
         FROM per_user pu
         FULL JOIN voids v ON v.user_id = pu.sold_by_id
         FULL JOIN cash c ON c.user_id = COALESCE(pu.sold_by_id, v.user_id)
         JOIN "user" u ON u.id = COALESCE(pu.sold_by_id, v.user_id, c.user_id)
        ORDER BY 3 DESC`,
      [ctx.clinicId, p.from, p.to],
    );
    return rows.map((r) => ({
      ...r,
      revenue: round2(r.revenue),
      basket: r.sales ? round2(Number(r.revenue) / r.sales) : 0,
      cashVariance: round2(r.cashVariance),
    }));
  }

  async suppliers(ctx: PharmacyContext, from?: string, to?: string) {
    const p = resolvePeriod(from, to);
    const rows = await this.q(
      `SELECT sup.id AS "supplierId", sup.name,
              COUNT(DISTINCT gr.id)::int AS receipts,
              COALESCE(SUM(gr.total_ttc), 0) AS purchases,
              AVG(EXTRACT(EPOCH FROM (gr.receipt_date::timestamp - po.order_date::timestamp)) / 86400) FILTER (WHERE po.id IS NOT NULL) AS avg_delay_days,
              (SELECT COALESCE(SUM(sr.total), 0) FROM pharmacy_supplier_return sr
                WHERE sr.supplier_id = sup.id AND sr.clinic_id = $1 AND sr.status = 'VALIDATED'
                  AND sr.created_at >= $2::date AND sr.created_at < ($3::date + 1)) AS returns
         FROM pharmacy_goods_receipt gr
         JOIN pharmacy_supplier sup ON sup.id = gr.supplier_id
         LEFT JOIN pharmacy_purchase_order po ON po.id = gr.purchase_order_id
        WHERE gr.clinic_id = $1 AND gr.status = 'VALIDATED' AND gr.receipt_date >= $2::date AND gr.receipt_date <= $3::date
        GROUP BY sup.id, sup.name
        ORDER BY purchases DESC`,
      [ctx.clinicId, p.from, p.to],
    );
    return rows.map((r) => ({
      supplierId: r.supplierId,
      name: r.name,
      receipts: r.receipts,
      purchases: round2(r.purchases),
      returns: round2(r.returns),
      avgDelayDays: r.avg_delay_days === null ? null : Math.round(Number(r.avg_delay_days) * 10) / 10,
    }));
  }

  // ── Stock ──────────────────────────────────────────────────────────────

  async stockHealth(ctx: PharmacyContext, from?: string, to?: string) {
    const p = resolvePeriod(from, to);
    const c = ctx.clinicId;
    const [value] = await this.q(
      `SELECT COALESCE(SUM(quantity * purchase_price), 0) AS at_cost FROM pharmacy_lot WHERE clinic_id = $1 AND deleted_at IS NULL AND quantity > 0 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid)`,
      [c],
    );
    const [cogs] = await this.q(`WITH ${NET_LINES} SELECT COALESCE(SUM(cost), 0) AS cost FROM net`, [c, p.from, p.to]);
    const days = Math.max(1, Math.round((new Date(p.to).getTime() - new Date(p.from).getTime()) / 86_400_000) + 1);
    const stockValue = Number(value.at_cost);
    const cost = Number(cogs.cost);
    const dead = await this.q(
      `SELECT p.id AS "productId", p.name, p.total_quantity AS qty,
              (SELECT COALESCE(SUM(l.quantity * l.purchase_price), 0) FROM pharmacy_lot l WHERE l.product_id = p.id AND l.quantity > 0 AND l.deleted_at IS NULL AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR l.branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid)) AS value,
              (SELECT MAX(m.created_at) FROM pharmacy_stock_movement m WHERE m.product_id = p.id AND m.type IN ('SALE', 'DISPENSE')) AS "lastSaleAt"
         FROM pharmacy_product p
        WHERE p.clinic_id = $1 AND p.deleted_at IS NULL AND p.total_quantity > 0
          AND NOT EXISTS (SELECT 1 FROM pharmacy_stock_movement m WHERE m.product_id = p.id AND m.type IN ('SALE', 'DISPENSE') AND m.created_at >= CURRENT_DATE - 90)
        ORDER BY value DESC LIMIT 50`,
      [c],
    );
    const [expiry] = await this.q(
      `SELECT COALESCE(SUM(-qty_delta * unit_cost), 0) AS lost, COUNT(*)::int AS movements FROM pharmacy_stock_movement
        WHERE clinic_id = $1 AND type = 'WRITE_OFF_EXPIRED' AND created_at >= $2::date AND created_at < ($3::date + 1)`,
      [c, p.from, p.to],
    );
    return {
      period: p,
      stockValue: round2(stockValue),
      costOfSales: round2(cost),
      // Times the stock turned over during the period (cost of sales / stock at cost)
      rotation: stockValue ? Math.round((cost / stockValue) * 100) / 100 : null,
      // Days the current stock lasts at the period's sales pace
      daysOfCover: cost ? Math.round(stockValue / (cost / days)) : null,
      deadStock: dead.map((d) => ({ ...d, value: round2(d.value) })),
      deadStockValue: round2(dead.reduce((s, d) => s + Number(d.value), 0)),
      expiryLosses: round2(expiry.lost),
    };
  }

  // ── Prescriptions / patients / Chifa ───────────────────────────────────

  async rxFunnel(ctx: PharmacyContext, from?: string, to?: string) {
    const p = resolvePeriod(from, to);
    const [f] = await this.q(
      `SELECT COUNT(*)::int AS sent,
              COUNT(*) FILTER (WHERE status NOT IN ('SENT', 'REJECTED', 'EXPIRED') OR status_history::text LIKE '%"ACCEPTED"%')::int AS accepted,
              COUNT(*) FILTER (WHERE status_history::text LIKE '%"READY"%' OR status IN ('PICKED_UP', 'DELIVERED', 'OUT_FOR_DELIVERY'))::int AS ready,
              COUNT(*) FILTER (WHERE dispense_id IS NOT NULL)::int AS dispensed,
              COUNT(*) FILTER (WHERE status IN ('PICKED_UP', 'DELIVERED'))::int AS completed,
              COUNT(*) FILTER (WHERE status = 'REJECTED')::int AS rejected,
              COUNT(*) FILTER (WHERE status = 'EXPIRED')::int AS expired,
              COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled,
              COUNT(*) FILTER (WHERE fulfillment_mode = 'DELIVERY')::int AS delivery
         FROM pharmacy_rx_request
        WHERE clinic_id = $1 AND created_at >= $2::date AND created_at < ($3::date + 1)`,
      [ctx.clinicId, p.from, p.to],
    );
    const reasons = await this.q(
      `SELECT rejection_reason AS reason, COUNT(*)::int AS count FROM pharmacy_rx_request
        WHERE clinic_id = $1 AND status = 'REJECTED' AND created_at >= $2::date AND created_at < ($3::date + 1)
        GROUP BY 1 ORDER BY 2 DESC`,
      [ctx.clinicId, p.from, p.to],
    );
    // Minutes from SENT to ACCEPTED / READY, from the status history
    const [timing] = await this.q(
      `SELECT AVG(EXTRACT(EPOCH FROM ((SELECT MIN((h->>'at')::timestamptz) FROM jsonb_array_elements(r.status_history) h WHERE h->>'status' = 'ACCEPTED') - r.created_at)) / 60) AS accept_min,
              AVG(EXTRACT(EPOCH FROM ((SELECT MIN((h->>'at')::timestamptz) FROM jsonb_array_elements(r.status_history) h WHERE h->>'status' = 'READY') - r.created_at)) / 60) AS ready_min
         FROM pharmacy_rx_request r
        WHERE r.clinic_id = $1 AND r.created_at >= $2::date AND r.created_at < ($3::date + 1)`,
      [ctx.clinicId, p.from, p.to],
    );
    return {
      period: p,
      funnel: f,
      rejectionReasons: reasons,
      avgAcceptMinutes: timing?.accept_min === null || timing?.accept_min === undefined ? null : Math.round(Number(timing.accept_min)),
      avgReadyMinutes: timing?.ready_min === null || timing?.ready_min === undefined ? null : Math.round(Number(timing.ready_min)),
      conversionPct: f.sent ? Math.round((f.dispensed / f.sent) * 1000) / 10 : null,
    };
  }

  async prescribers(ctx: PharmacyContext, from?: string, to?: string) {
    const p = resolvePeriod(from, to);
    const rows = await this.q(
      `SELECT COALESCE(d.prescriber_name, '—') AS prescriber,
              CASE WHEN d.prescription_id IS NOT NULL THEN 'SHIFFA' ELSE 'PAPER' END AS source,
              COUNT(*)::int AS prescriptions,
              COALESCE(SUM(s.total), 0) AS revenue
         FROM pharmacy_dispense d
         LEFT JOIN pharmacy_sale s ON s.id = d.sale_id AND s.status <> 'VOIDED'
        WHERE d.clinic_id = $1 AND d.created_at >= $2::date AND d.created_at < ($3::date + 1)
        GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 30`,
      [ctx.clinicId, p.from, p.to],
    );
    return rows.map((r) => ({ ...r, revenue: round2(r.revenue) }));
  }

  /** Identified customers (Shiffa patient or credit account): new vs returning in the period. */
  async patients(ctx: PharmacyContext, from?: string, to?: string) {
    const p = resolvePeriod(from, to);
    const [r] = await this.q(
      `WITH buyers AS (
         SELECT COALESCE(patient_id::text, 'acc:' || customer_account_id::text) AS who, MIN(created_at) AS first_in_period
           FROM pharmacy_sale
          WHERE clinic_id = $1 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) AND status <> 'VOIDED' AND (patient_id IS NOT NULL OR customer_account_id IS NOT NULL)
            AND created_at >= $2::date AND created_at < ($3::date + 1)
          GROUP BY 1
       ),
       before AS (
         SELECT DISTINCT COALESCE(patient_id::text, 'acc:' || customer_account_id::text) AS who
           FROM pharmacy_sale
          WHERE clinic_id = $1 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) AND status <> 'VOIDED' AND (patient_id IS NOT NULL OR customer_account_id IS NOT NULL) AND created_at < $2::date
       )
       SELECT COUNT(*)::int AS identified,
              COUNT(*) FILTER (WHERE b.who IS NULL)::int AS new_customers,
              COUNT(*) FILTER (WHERE b.who IS NOT NULL)::int AS returning_customers
         FROM buyers x LEFT JOIN before b ON b.who = x.who`,
      [ctx.clinicId, p.from, p.to],
    );
    const [anon] = await this.q(
      `SELECT COUNT(*)::int AS anonymous FROM pharmacy_sale
        WHERE clinic_id = $1 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) AND status <> 'VOIDED' AND patient_id IS NULL AND customer_account_id IS NULL
          AND created_at >= $2::date AND created_at < ($3::date + 1)`,
      [ctx.clinicId, p.from, p.to],
    );
    return {
      period: p,
      identified: r.identified,
      newCustomers: r.new_customers,
      returningCustomers: r.returning_customers,
      retentionPct: r.identified ? Math.round((r.returning_customers / r.identified) * 1000) / 10 : null,
      anonymousSales: anon.anonymous,
    };
  }

  async chifa(ctx: PharmacyContext, from?: string, to?: string) {
    const p = resolvePeriod(from, to);
    const byOrganism = await this.q(
      `SELECT o.code, o.name,
              COALESCE(SUM(l.amount_claimed), 0) AS claimed,
              COALESCE(SUM(l.amount_paid), 0) AS paid,
              COALESCE(SUM(l.amount_claimed) FILTER (WHERE l.status IN ('REJECTED', 'RECLAIMED', 'WRITTEN_OFF')), 0) AS rejected,
              COALESCE(SUM(l.amount_claimed) FILTER (WHERE l.status = 'PENDING'), 0) AS pending
         FROM pharmacy_chifa_claim_line l
         JOIN pharmacy_chifa_claim c ON c.id = l.claim_id
         JOIN pharmacy_insurance_organism o ON o.id = c.organism_id
        WHERE l.clinic_id = $1 AND l.sale_date >= $2::date AND l.sale_date < ($3::date + 1)
        GROUP BY o.code, o.name ORDER BY claimed DESC`,
      [ctx.clinicId, p.from, p.to],
    );
    const reasons = await this.q(
      `SELECT rejection_reason AS reason, COUNT(*)::int AS count, COALESCE(SUM(amount_claimed), 0) AS amount
         FROM pharmacy_chifa_claim_line
        WHERE clinic_id = $1 AND rejection_reason IS NOT NULL AND sale_date >= $2::date AND sale_date < ($3::date + 1)
        GROUP BY 1 ORDER BY 2 DESC`,
      [ctx.clinicId, p.from, p.to],
    );
    const [unclaimed] = await this.q(
      `SELECT COALESCE(SUM(payer_total), 0) AS amount FROM pharmacy_sale WHERE clinic_id = $1 AND (NULLIF(current_setting('app.branch_id', true), '') IS NULL OR branch_id = NULLIF(current_setting('app.branch_id', true), '')::uuid) AND status <> 'VOIDED' AND chifa_claim_status = 'UNCLAIMED'`,
      [ctx.clinicId],
    );
    return {
      period: p,
      unclaimed: round2(unclaimed.amount),
      byOrganism: byOrganism.map((r) => ({ code: r.code, name: r.name, claimed: round2(r.claimed), paid: round2(r.paid), rejected: round2(r.rejected), pending: round2(r.pending) })),
      rejectionReasons: reasons.map((r) => ({ ...r, amount: round2(r.amount) })),
    };
  }
}

function isoDaysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
