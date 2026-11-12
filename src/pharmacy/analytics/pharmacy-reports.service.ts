import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PharmacyContext } from '../common/pharmacy-access.guard';
import { ExportFormat, buildExport } from '../common/export.util';
import { resolvePeriod, round2 } from './analytics-math';

/**
 * Downloadable reports that are not already a list export (plan step 16).
 * Sales journal, dispensing log, controlled-drug register, stock movements,
 * cash sessions, credits and inventory gaps are exported from their own lists.
 */
@Injectable()
export class PharmacyReportsService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Valued stock at a date (default today), at cost and at sale price. For a
   * past date, each lot's quantity is rebuilt from the ledger:
   * quantity then = quantity now − movements after that date.
   */
  async stockValuation(ctx: PharmacyContext, asOf: string | undefined, format: ExportFormat) {
    const date = asOf ?? new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BadRequestException('Invalid date');
    const rows = await this.dataSource.query(
      `SELECT p.name, p.family, l.batch_number, l.expiry_date, x.qty, l.purchase_price, p.sale_price,
              x.qty * l.purchase_price AS value_cost, x.qty * p.sale_price AS value_sale
         FROM pharmacy_lot l
         JOIN pharmacy_product p ON p.id = l.product_id
         CROSS JOIN LATERAL (
           SELECT l.quantity - COALESCE((
             SELECT SUM(m.qty_delta) FROM pharmacy_stock_movement m
              WHERE m.lot_id = l.id AND m.created_at >= ($2::date + 1)
                AND m.type NOT IN ('RESERVATION', 'RELEASE', 'LOT_CORRECTION')
           ), 0) AS qty
         ) x
        WHERE l.clinic_id = $1 AND l.deleted_at IS NULL AND l.created_at < ($2::date + 1) AND x.qty <> 0
          AND ($3::uuid IS NULL OR l.branch_id = $3)
        ORDER BY p.name, l.expiry_date NULLS LAST`,
      [ctx.clinicId, date, ctx.branchId],
    );
    return buildExport(
      rows,
      [
        { header: 'Produit', value: (r: any) => r.name },
        { header: 'Famille', value: (r: any) => r.family },
        { header: 'Lot', value: (r: any) => r.batch_number },
        { header: 'Péremption', value: (r: any) => r.expiry_date },
        { header: 'Quantité', value: (r: any) => Number(r.qty) },
        { header: 'Coût unitaire', value: (r: any) => round2(r.purchase_price) },
        { header: 'Prix de vente', value: (r: any) => round2(r.sale_price) },
        { header: 'Valeur au coût', value: (r: any) => round2(r.value_cost) },
        { header: 'Valeur à la vente', value: (r: any) => round2(r.value_sale) },
      ],
      `etat-stock-valorise-${date}`,
      format,
    );
  }

  /** Expired lots and lots expiring within `days` (default: the pharmacy's alert window). */
  async expiry(ctx: PharmacyContext, days: number | undefined, format: ExportFormat) {
    const rows = await this.dataSource.query(
      `SELECT p.name, l.batch_number, l.expiry_date, l.quantity, l.purchase_price, l.quantity * l.purchase_price AS value,
              (l.expiry_date - CURRENT_DATE) AS days_left
         FROM pharmacy_lot l
         JOIN pharmacy_product p ON p.id = l.product_id
         LEFT JOIN pharmacy_settings s ON s.clinic_id = l.clinic_id
        WHERE l.clinic_id = $1 AND l.deleted_at IS NULL AND l.quantity > 0 AND l.expiry_date IS NOT NULL
          AND l.expiry_date <= CURRENT_DATE + COALESCE($2::int, s.expiry_alert_days, 90)
          AND ($3::uuid IS NULL OR l.branch_id = $3)
        ORDER BY l.expiry_date`,
      [ctx.clinicId, days ?? null, ctx.branchId],
    );
    return buildExport(
      rows,
      [
        { header: 'Produit', value: (r: any) => r.name },
        { header: 'Lot', value: (r: any) => r.batch_number },
        { header: 'Péremption', value: (r: any) => r.expiry_date },
        { header: 'Jours restants', value: (r: any) => Number(r.days_left) },
        { header: 'Quantité', value: (r: any) => Number(r.quantity) },
        { header: 'Valeur au coût', value: (r: any) => round2(r.value) },
      ],
      `peremptions-${new Date().toISOString().slice(0, 10)}`,
      format,
    );
  }

  /** Validated receipts of the period, line by line, by supplier. */
  async purchases(ctx: PharmacyContext, from: string | undefined, to: string | undefined, format: ExportFormat) {
    const p = resolvePeriod(from, to);
    const rows = await this.dataSource.query(
      `SELECT sup.name AS supplier, gr.number, gr.receipt_date, gr.supplier_invoice_number, pr.name AS product,
              i.qty_received, i.qty_free, i.unit_price_ht, i.tva_rate, i.line_total_ht
         FROM pharmacy_goods_receipt gr
         JOIN pharmacy_supplier sup ON sup.id = gr.supplier_id
         JOIN pharmacy_goods_receipt_item i ON i.receipt_id = gr.id
         JOIN pharmacy_product pr ON pr.id = i.product_id
        WHERE gr.clinic_id = $1 AND gr.status = 'VALIDATED' AND gr.receipt_date BETWEEN $2::date AND $3::date
          AND ($4::uuid IS NULL OR gr.branch_id = $4)
        ORDER BY sup.name, gr.receipt_date, gr.number`,
      [ctx.clinicId, p.from, p.to, ctx.branchId],
    );
    return buildExport(
      rows,
      [
        { header: 'Fournisseur', value: (r: any) => r.supplier },
        { header: 'Réception', value: (r: any) => r.number },
        { header: 'Date', value: (r: any) => r.receipt_date },
        { header: 'N° facture', value: (r: any) => r.supplier_invoice_number },
        { header: 'Produit', value: (r: any) => r.product },
        { header: 'Qté', value: (r: any) => Number(r.qty_received) },
        { header: 'UG', value: (r: any) => Number(r.qty_free) },
        { header: 'P.U. HT', value: (r: any) => round2(r.unit_price_ht) },
        { header: 'TVA %', value: (r: any) => Number(r.tva_rate) },
        { header: 'Total HT', value: (r: any) => round2(r.line_total_ht) },
      ],
      `achats-${p.from}-${p.to}`,
      format,
    );
  }

  /** Insurer shares not yet paid: unclaimed sales and pending bordereau lines. */
  async chifaReceivables(ctx: PharmacyContext, format: ExportFormat) {
    const rows = await this.dataSource.query(
      `SELECT o.code AS organism, s.number, s.created_at, i.beneficiary_name, i.insured_number, s.payer_total AS amount, 'À réclamer' AS state, NULL AS claim
         FROM pharmacy_sale s
         LEFT JOIN pharmacy_patient_insurance i ON i.id = s.patient_insurance_id
         LEFT JOIN pharmacy_insurance_organism o ON o.id = s.chifa_organism_id
        WHERE s.clinic_id = $1 AND s.status <> 'VOIDED' AND s.chifa_claim_status = 'UNCLAIMED'
          AND ($2::uuid IS NULL OR s.branch_id = $2)
       UNION ALL
       SELECT o.code, l.sale_number, l.sale_date, l.beneficiary_name, l.insured_number, l.amount_claimed, 'En attente de paiement', c.number
         FROM pharmacy_chifa_claim_line l
         JOIN pharmacy_chifa_claim c ON c.id = l.claim_id
         JOIN pharmacy_insurance_organism o ON o.id = c.organism_id
        WHERE l.clinic_id = $1 AND l.status = 'PENDING'
          AND ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM pharmacy_sale ls WHERE ls.id = l.sale_id AND ls.branch_id = $2))
       ORDER BY 1, 3`,
      [ctx.clinicId, ctx.branchId],
    );
    return buildExport(
      rows,
      [
        { header: 'Organisme', value: (r: any) => r.organism },
        { header: 'Vente', value: (r: any) => r.number },
        { header: 'Date', value: (r: any) => r.created_at },
        { header: 'Bénéficiaire', value: (r: any) => r.beneficiary_name },
        { header: "N° d'immatriculation", value: (r: any) => r.insured_number },
        { header: 'Montant', value: (r: any) => round2(r.amount) },
        { header: 'État', value: (r: any) => r.state },
        { header: 'Bordereau', value: (r: any) => r.claim },
      ],
      `creances-chifa-${new Date().toISOString().slice(0, 10)}`,
      format,
    );
  }

  /** VAT collected on sales (parapharmacy), by rate, net of returns. */
  async vat(ctx: PharmacyContext, from: string | undefined, to: string | undefined, format: ExportFormat) {
    const p = resolvePeriod(from, to);
    const rows = await this.dataSource.query(
      `SELECT i.tva_rate,
              SUM(i.line_total * (i.qty - i.qty_returned)::numeric / NULLIF(i.qty, 0)) AS ttc,
              SUM((i.line_total * (i.qty - i.qty_returned)::numeric / NULLIF(i.qty, 0)) * i.tva_rate / (100 + i.tva_rate)) AS tva
         FROM pharmacy_sale s JOIN pharmacy_sale_item i ON i.sale_id = s.id
        WHERE s.clinic_id = $1 AND s.status <> 'VOIDED' AND i.tva_rate > 0
          AND ($4::uuid IS NULL OR s.branch_id = $4)
          AND s.created_at >= $2::date AND s.created_at < ($3::date + 1)
        GROUP BY i.tva_rate ORDER BY i.tva_rate`,
      [ctx.clinicId, p.from, p.to, ctx.branchId],
    );
    return buildExport(
      rows,
      [
        { header: 'Taux TVA %', value: (r: any) => Number(r.tva_rate) },
        { header: 'Ventes TTC', value: (r: any) => round2(r.ttc) },
        { header: 'Base HT', value: (r: any) => round2(Number(r.ttc) - Number(r.tva)) },
        { header: 'TVA collectée', value: (r: any) => round2(r.tva) },
      ],
      `tva-collectee-${p.from}-${p.to}`,
      format,
    );
  }
}
