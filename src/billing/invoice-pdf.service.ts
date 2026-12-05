import { Inject, Injectable, Logger } from '@nestjs/common';
import * as PDFDocument from 'pdfkit';
import { DataSource } from 'typeorm';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { StorageService } from 'src/storage/storage.service';
import { InvoiceEntity } from './entity/invoice.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { embedFonts } from 'src/common/pdf/pdf-fonts';
import { PDF_LOGO_CACHE } from 'src/common/pdf/pdf-theme.module';
import {
  DEFAULT_PALETTE,
  HeaderContext,
  LayoutCtx,
  PAGE_SIZES,
  buildThemeFromConfig,
  calcAge,
  drawFooter,
  drawHeader,
  drawLetterhead,
  drawPatientBar,
  drawStampBlock,
  hasValue,
  resolveFontSet,
  resolveLogoBuffer,
  san,
} from 'src/common/pdf/pdf-theme';
import { PrescriptionPrintConfigService } from 'src/prescription_print_config/prescription_print_config.service';
import { facilityMainPhone } from 'src/common/utils/facility-phone';
import { specialtyPractitioner } from 'src/specialty/catalog/specialty-catalog.service';

/** Prefix used by PDFs that were stored in the private bucket (cleanup only). */
export const INVOICE_PDF_PREFIX = 'medoc:';

export const FACILITY_LINE: Record<string, string> = {
  LABORATORY: "Laboratoire d'analyses médicales",
  RADIOLOGY: "Centre d'imagerie médicale",
  HOSPITAL: 'Établissement de santé',
  PHARMACY: 'Pharmacie',
  CLINIC: 'Cabinet médical',
};

const STATUS: Record<string, { label: string; color: string; bg: string }> = {
  DRAFT: { label: 'Brouillon', color: '#64748B', bg: '#F1F5F9' },
  FINALIZED: { label: 'À régler', color: '#B45309', bg: '#FEF3C7' },
  PARTIALLY_PAID: { label: 'Partiellement réglée', color: '#B45309', bg: '#FEF3C7' },
  PAID: { label: 'Acquittée', color: '#047857', bg: '#D1FAE5' },
  OVERDUE: { label: 'En retard', color: '#BE123C', bg: '#FFE4E6' },
  CANCELLED: { label: 'Annulée', color: '#BE123C', bg: '#FFE4E6' },
  REFUNDED: { label: 'Remboursée', color: '#475569', bg: '#E2E8F0' },
};

export const METHOD: Record<string, string> = {
  CASH: 'Espèces',
  CARD: 'Carte',
  BANK_TRANSFER: 'Virement',
  MOBILE_PAYMENT: 'Paiement mobile',
  INSURANCE: 'Assurance',
  CORPORATE: 'Convention',
  OTHER: 'Autre',
};

export const money = (n: number) =>
  `${Number(n || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[  ]/g, ' ')} DA`;

// ─── Amount in words (French), for "Arrêtée la présente facture à la somme de…" ───

const UNITS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
const TENS = ['', 'dix', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];

function below100(n: number): string {
  if (n <= 16) return UNITS[n];
  if (n < 20) return `dix-${UNITS[n - 10]}`;
  if (n < 70) {
    const t = Math.floor(n / 10), u = n % 10;
    return u === 0 ? TENS[t] : u === 1 ? `${TENS[t]} et un` : `${TENS[t]}-${UNITS[u]}`;
  }
  if (n < 80) return n === 71 ? 'soixante et onze' : `soixante-${below100(n - 60)}`;
  return n === 80 ? 'quatre-vingts' : `quatre-vingt-${below100(n - 80)}`;
}
function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  const head = h === 0 ? '' : h === 1 ? 'cent' : `${UNITS[h]} cent${r === 0 ? 's' : ''}`;
  return [head, r ? below100(r) : ''].filter(Boolean).join(' ');
}
/** 155000 → "cent cinquante-cinq mille". */
export function frenchNumber(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return 'zéro';
  const parts: string[] = [];
  const scales: [number, string, string][] = [[1e9, 'milliard', 'milliards'], [1e6, 'million', 'millions']];
  for (const [v, one, many] of scales) {
    const q = Math.floor(n / v);
    if (q) parts.push(`${below1000(q)} ${q > 1 ? many : one}`);
    n %= v;
  }
  const k = Math.floor(n / 1000);
  if (k) parts.push(k === 1 ? 'mille' : `${below1000(k).replace(/cents$/, 'cent')} mille`);
  n %= 1000;
  if (n) parts.push(below1000(n));
  return parts.join(' ');
}
export function amountInWords(total: number): string {
  const dinars = Math.floor(Math.round(total * 100) / 100);
  const cts = Math.round((total - dinars) * 100);
  const d = `${frenchNumber(dinars)} dinar${dinars > 1 ? 's' : ''} algérien${dinars > 1 ? 's' : ''}`;
  return cts ? `${d} et ${frenchNumber(cts)} centime${cts > 1 ? 's' : ''}` : d;
}

/**
 * Invoice PDFs are rendered on demand from the CURRENT invoice data and are
 * never stored. An invoice changes in many places (edits, lines, payments,
 * refunds, radiology billing, the overdue job, a renamed patient or clinic…),
 * so a saved copy goes stale; rendering each time is always correct, keeps no
 * medical/financial file at rest, and takes a few milliseconds.
 *
 * Same paper as the other documents (letterhead, patient bar, accent colour of the
 * issuer's print settings), for every kind of facility: practice, clinic, lab, imaging.
 */
@Injectable()
export class InvoicePdfService {
  private readonly logger = new Logger(InvoicePdfService.name);

  constructor(
    private readonly storageService: StorageService,
    private readonly dataSource: DataSource,
    private readonly printConfigService: PrescriptionPrintConfigService,
    @Inject(PDF_LOGO_CACHE) private readonly logoCache: Map<string, Buffer>,
  ) {}

  /** The PDF of the invoice as it is right now. */
  render(invoice: InvoiceEntity, opts: { devis?: boolean } = {}): Promise<Buffer> {
    // a devis is the estimate of a draft (acts planned, not billed yet)
    return this.generatePdfBuffer(invoice, !!opts.devis && invoice.status === 'DRAFT');
  }

  /** Remove a PDF stored by an older version (private bucket or old invoice bucket). Best effort. */
  async deleteStored(ref: string | null | undefined): Promise<void> {
    if (!ref) return;
    try {
      if (ref.startsWith(INVOICE_PDF_PREFIX)) {
        await this.storageService.deleteExactFile('medoc', ref.slice(INVOICE_PDF_PREFIX.length));
      } else {
        await this.storageService.deleteFromUrl('invoice', ref);
      }
    } catch (e: any) {
      this.logger.warn(`Could not delete old invoice PDF "${ref}": ${e.message}`);
    }
  }

  private async generatePdfBuffer(invoice: InvoiceEntity, devis = false): Promise<Buffer> {
    const ds = this.dataSource;
    const patient = invoice.patientId ? await ds.getRepository(PatientEntity).findOne({ where: { id: invoice.patientId } }) : null;
    const doctor = invoice.doctorId
      ? await ds.getRepository(DoctorEntity).findOne({ where: { id: invoice.doctorId }, relations: ['user'] })
      : null;
    const clinic = invoice.clinicId ? await ds.getRepository(ClinicEntity).findOne({ where: { id: invoice.clinicId } }) : null;
    const branch = invoice.branchId
      ? await ds.getRepository(ClinicBranchEntity).findOne({ where: { id: invoice.branchId } }).catch(() => null)
      : null;
    const payments: { amount: string; method: string; reference: string | null; paidAt: Date }[] = await ds
      .query(
        `SELECT amount, method, reference, paid_at AS "paidAt" FROM billing_payment
          WHERE invoice_id = $1 AND status = 'COMPLETED' ORDER BY paid_at`,
        [invoice.id],
      )
      .catch(() => []);

    // the issuer's print settings: the doctor's for a practice invoice, the defaults otherwise
    const config = await this.printConfigService.findEffectiveConfigWithOverride(doctor?.id ?? null);
    const vis = config.fieldMap as unknown as Record<string, boolean>;
    const theme = buildThemeFromConfig(config);
    const fonts = resolveFontSet(config);
    const page = PAGE_SIZES.A4;
    const { margin: MARGIN, contentW: CONTENT_W, height: PAGE_H } = page;
    const layout: LayoutCtx = { margin: MARGIN, contentW: CONTENT_W, fonts };

    const logoUrl = config.logoUrl || branch?.logoImageUrl || clinic?.logoImageUrl;
    const logo = config.showLogo !== false && logoUrl ? await resolveLogoBuffer(logoUrl, this.logoCache, this.logger) : null;
    const letterhead = config.letterheadImageUrl ? await resolveLogoBuffer(config.letterheadImageUrl, this.logoCache, this.logger) : null;
    const phone = branch?.phoneNumber || (await facilityMainPhone(ds, clinic?.id).catch(() => null)) || '';
    const doctorName = doctor?.user ? `Dr. ${san(doctor.user.firstName)} ${san(doctor.user.lastName)}` : null;
    const issuer = san(branch?.name || clinic?.name || 'Établissement de santé');
    const patientName = patient
      ? san(`${patient.firstName || ''} ${patient.lastName || ''}`.trim())
      : san(invoice.patientName || '');
    const number = devis
      ? `DEV-${format(new Date(invoice.createdAt), 'yyyy')}-${invoice.id.slice(0, 6).toUpperCase()}`
      : invoice.invoiceNumber || 'Brouillon';
    const TITLE = devis ? 'DEVIS' : 'FACTURE';

    const doc = embedFonts(new PDFDocument({
      size: [page.width, page.height],
      margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
      bufferPages: true,
      info: { Title: `${devis ? 'Devis' : 'Facture'} ${number}`, Author: doctorName ?? issuer },
    }));
    const chunks: Buffer[] = [];
    const done = new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });

    try {
      if (letterhead) drawLetterhead(doc, letterhead, page.width, page.height, this.logger);
      if (vis.header !== false) {
        const header: HeaderContext = {
          clinicName: issuer,
          contactLine: [san(branch?.address || ''), phone ? `Tél : ${san(phone)}` : ''].filter(Boolean).join('  ·  '),
          doctorLine: doctorName
            ? `${doctorName}  ·  ${san(specialtyPractitioner(doctor?.specialization) || 'Médecin')}`
            : FACILITY_LINE[clinic?.facilityType ?? 'CLINIC'] ?? FACILITY_LINE.CLINIC,
          ordreNumber: doctor?.ordreNumber ?? null,
        };
        await drawHeader(doc, layout, theme, header, logo, config, this.logger);
      }
      if (patientName && vis.patientBar !== false) {
        const age = patient?.dateOfBirth ? calcAge(new Date(patient.dateOfBirth)) : null;
        drawPatientBar(doc, layout, theme, {
          patientName,
          rightInfo: age !== null ? `Âge : ${age} ans` : undefined,
          barHeight: 24,
        });
      }

      const bottom = PAGE_H - MARGIN - 40;
      const ensure = (h: number) => {
        if (doc.y + h > bottom) { doc.addPage(); doc.y = MARGIN + 10; return true; }
        return false;
      };

      // ── title band ──
      const ty = doc.y;
      const st = STATUS[invoice.status] ?? STATUS.FINALIZED;
      doc.roundedRect(MARGIN, ty, CONTENT_W, 44, 6).fillAndStroke(theme.accentLight, theme.accentMid);
      doc.fillColor(theme.accent).font(fonts.bold).fontSize(13).text(TITLE, MARGIN + 12, ty + 8, { lineBreak: false });
      if (!devis) {
        // status pill next to the title
        doc.font(fonts.bold).fontSize(7);
        const pillW = doc.widthOfString(st.label.toUpperCase()) + 14;
        const pillX = MARGIN + 12 + doc.font(fonts.bold).fontSize(13).widthOfString(TITLE) + 10;
        doc.roundedRect(pillX, ty + 9, pillW, 13, 6.5).fill(st.bg);
        doc.font(fonts.bold).fontSize(7).fillColor(st.color).text(st.label.toUpperCase(), pillX, ty + 12.3, { width: pillW, align: 'center', lineBreak: false });
      }
      doc.fillColor(DEFAULT_PALETTE.textMuted).font(fonts.regular).fontSize(8.5)
        .text(hasValue(invoice.notes) ? san(invoice.notes!) : devis ? 'Devis de soins' : 'Facture de soins', MARGIN + 12, ty + 27, { width: CONTENT_W / 2, lineBreak: false, ellipsis: true });
      doc.font(fonts.bold).fontSize(8.5).fillColor(DEFAULT_PALETTE.textDark)
        .text(`N° ${san(number)}  ·  ${format(new Date(invoice.createdAt), 'dd/MM/yyyy')}`, MARGIN + 12, ty + 11, { width: CONTENT_W - 24, align: 'right' });
      if (devis) {
        doc.font(fonts.regular).fontSize(8).fillColor(DEFAULT_PALETTE.textMuted)
          .text(`Valable jusqu'au ${format(new Date(new Date(invoice.createdAt).getTime() + 90 * 86_400_000), 'dd/MM/yyyy')}`, MARGIN + 12, ty + 27, { width: CONTENT_W - 24, align: 'right' });
      } else if (invoice.dueDate && !['PAID', 'CANCELLED', 'REFUNDED'].includes(invoice.status)) {
        doc.font(fonts.regular).fontSize(8).fillColor(DEFAULT_PALETTE.textMuted)
          .text(`Échéance : ${format(new Date(invoice.dueDate), 'dd/MM/yyyy')}`, MARGIN + 12, ty + 27, { width: CONTENT_W - 24, align: 'right' });
      } else if (doctorName && vis.header === false) {
        doc.font(fonts.regular).fontSize(8).fillColor(DEFAULT_PALETTE.textMuted).text(doctorName, MARGIN + 12, ty + 27, { width: CONTENT_W - 24, align: 'right' });
      }
      doc.y = ty + 44 + 14;

      // ── lines ──
      const items = [...(invoice.items ?? [])].sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
      const anyDiscount = items.some((i) => Number(i.discountPct) > 0);
      const NUM = 78;
      const cols = [
        { key: 'desc', label: 'Désignation', w: CONTENT_W - 40 - NUM * (anyDiscount ? 3 : 2), align: 'left' as const },
        { key: 'qty', label: 'Qté', w: 40, align: 'center' as const },
        { key: 'unit', label: 'Prix unitaire', w: NUM, align: 'right' as const },
        ...(anyDiscount ? [{ key: 'disc', label: 'Remise', w: NUM, align: 'right' as const }] : []),
        { key: 'total', label: 'Montant', w: NUM, align: 'right' as const },
      ];
      const head = () => {
        const y = doc.y;
        doc.rect(MARGIN, y, CONTENT_W, 18).fill(theme.accent);
        let x = MARGIN;
        doc.font(fonts.bold).fontSize(7.5).fillColor('#FFFFFF');
        for (const c of cols) {
          doc.text(c.label, x + 6, y + 5.5, { width: c.w - 12, align: c.align, lineBreak: false });
          x += c.w;
        }
        doc.y = y + 18;
      };
      head();
      if (!items.length) {
        const y = doc.y;
        doc.font(fonts.regular).fontSize(8.5).fillColor(DEFAULT_PALETTE.textLight).text('Aucune ligne', MARGIN + 6, y + 6, { width: CONTENT_W - 12 });
        doc.y = y + 22;
      }
      let zebra = false;
      for (const it of items) {
        const cells: Record<string, string> = {
          desc: san(it.description),
          qty: String(Number(it.quantity)),
          unit: money(Number(it.unitPrice)),
          disc: Number(it.discountPct) > 0 ? `${Number(it.discountPct)} %` : '—',
          total: money(Number(it.total)),
        };
        doc.font(fonts.regular).fontSize(8.5);
        const h = Math.max(20, doc.heightOfString(cells.desc, { width: cols[0].w - 12 }) + 10);
        if (ensure(h)) head();
        const ry = doc.y;
        if (zebra) doc.rect(MARGIN, ry, CONTENT_W, h).fill('#FAFBFC');
        zebra = !zebra;
        let x = MARGIN;
        for (const c of cols) {
          doc.font(c.key === 'total' ? fonts.bold : fonts.regular).fontSize(8.5).fillColor(DEFAULT_PALETTE.textDark)
            .text(cells[c.key], x + 6, ry + 5.5, { width: c.w - 12, align: c.align });
          x += c.w;
        }
        doc.moveTo(MARGIN, ry + h).lineTo(MARGIN + CONTENT_W, ry + h).lineWidth(0.5).strokeColor('#E2E8F0').stroke();
        doc.y = ry + h;
      }

      // ── totals ──
      const subtotal = Number(invoice.subtotal) || 0;
      const discount = (Number(invoice.discountAmount) || 0) + (subtotal * (Number(invoice.discountPct) || 0)) / 100;
      const taxed = !invoice.isTaxExempt && invoice.taxType !== 'EXEMPT' && Number(invoice.taxAmount) > 0;
      const coverage = Number(invoice.insuranceCoverage) || 0;
      const lateFee = Number(invoice.lateFeeAmount) || 0;
      const total = Number(invoice.totalAmount) || 0;
      const paid = Number(invoice.paidAmount) || 0;
      const rest = Math.max(0, total - paid);
      const rows: [string, string][] = [['Sous-total', money(subtotal)]];
      if (discount > 0) rows.push(['Remise', `− ${money(discount)}`]);
      if (taxed) rows.push([`TVA (${Number(invoice.taxRate)} %)`, money(Number(invoice.taxAmount))]);
      if (coverage > 0) rows.push(['Prise en charge', `− ${money(coverage)}`]);
      if (lateFee > 0) rows.push(['Pénalités de retard', money(lateFee)]);
      const boxH = 14 + rows.length * 15 + 8 + 20 + (devis ? 0 : 8 + 30);
      ensure(boxH + 16);
      doc.y += 12;
      const bw = 236, bx = MARGIN + CONTENT_W - bw, by = doc.y;
      const line = (label: string, value: string, y: number, o: { strong?: boolean; color?: string; size?: number } = {}) => {
        doc.font(o.strong ? fonts.bold : fonts.regular).fontSize(o.size ?? 8.5).fillColor(o.color ?? DEFAULT_PALETTE.textMuted)
          .text(label, bx + 12, y, { width: bw - 130, lineBreak: false });
        doc.text(value, bx + bw - 124, y, { width: 112, align: 'right', lineBreak: false });
      };
      doc.roundedRect(bx, by, bw, boxH, 6).lineWidth(0.8).strokeColor(theme.accentMid).stroke();
      let yy = by + 10;
      for (const [l, v] of rows) { line(l, v, yy); yy += 15; }
      doc.moveTo(bx + 12, yy + 2).lineTo(bx + bw - 12, yy + 2).lineWidth(0.5).strokeColor('#E2E8F0').stroke();
      yy += 9;
      line('Net à payer', money(total), yy, { strong: true, color: theme.accent, size: 10.5 });
      yy += 22;
      if (!devis) {
        doc.roundedRect(bx + 6, yy - 4, bw - 12, 34, 5).fill(rest > 0 ? '#FFF7ED' : '#ECFDF5');
        line('Réglé', money(paid), yy + 1);
        line('Reste à payer', money(rest), yy + 15, { strong: true, color: rest > 0 ? '#BE123C' : '#047857' });
      }

      // left column: amount in words, then the payments received
      const lw = CONTENT_W - bw - 18;
      doc.font(fonts.regular).fontSize(7.5).fillColor(DEFAULT_PALETTE.textMuted)
        .text(devis ? 'Arrêté le présent devis à la somme de :' : 'Arrêtée la présente facture à la somme de :', MARGIN, by + 4, { width: lw });
      doc.font(fonts.bold).fontSize(8.5).fillColor(DEFAULT_PALETTE.textDark)
        .text(`${amountInWords(total).replace(/^./, (c) => c.toUpperCase())}.`, MARGIN, doc.y + 2, { width: lw });
      if (devis) {
        doc.font(fonts.regular).fontSize(7.5).fillColor(DEFAULT_PALETTE.textLight)
          .text('Devis valable trois mois. Les montants peuvent évoluer selon les constatations cliniques ; toute modification vous sera proposée avant d’être réalisée.', MARGIN, doc.y + 8, { width: lw });
      }
      if (!devis && payments.length) {
        doc.y += 10;
        doc.font(fonts.bold).fontSize(7.5).fillColor(DEFAULT_PALETTE.textMuted).text('RÈGLEMENTS', MARGIN, doc.y, { width: lw, characterSpacing: 0.4 });
        doc.y += 3;
        for (const p of payments.slice(0, 8)) {
          const py = doc.y;
          const ref = hasValue(p.reference) ? ` · ${san(p.reference!)}` : '';
          doc.font(fonts.regular).fontSize(8).fillColor(DEFAULT_PALETTE.textDark)
            .text(`${format(new Date(p.paidAt), 'dd/MM/yyyy')}  ${METHOD[p.method] ?? p.method}${ref}`, MARGIN, py, { width: lw - 90, lineBreak: false, ellipsis: true });
          doc.font(fonts.bold).text(money(Number(p.amount)), MARGIN + lw - 90, py, { width: 90, align: 'right', lineBreak: false });
          doc.y = py + 12;
        }
      }
      if (invoice.status === 'CANCELLED' && hasValue(invoice.cancellationReason)) {
        doc.y += 6;
        doc.font(fonts.regular).fontSize(8).fillColor('#BE123C').text(`Annulée : ${san(invoice.cancellationReason!)}`, MARGIN, doc.y, { width: lw });
      }
      doc.y = Math.max(doc.y, by + boxH) + 16;

      // ── place, date and stamp at the foot of the page ──
      const signH = 12 + 62 + 16;
      ensure(signH);
      doc.y = Math.max(doc.y, bottom - signH);
      const commune = branch?.commune || '';
      doc.fillColor(DEFAULT_PALETTE.textDark).fontSize(8.5).font(fonts.regular)
        .text(`Fait ${hasValue(commune) ? `à ${san(commune)}, ` : ''}le ${format(new Date(invoice.finalizedAt ?? invoice.createdAt), 'dd MMMM yyyy', { locale: fr })}`, MARGIN, doc.y);
      doc.y += 12;
      if (devis) {
        const sy = doc.y, sw = (CONTENT_W - 12) / 2;
        drawStampBlock(doc, layout, theme, { twoBoxes: true, stampBoxY: sy, boxH: 62, primaryLabel: 'Cachet et signature du praticien', secondaryLabel: 'Bon pour accord · signature du patient' });
        doc.font(fonts.bold).fontSize(8).fillColor(DEFAULT_PALETTE.textDark).text(doctorName ?? issuer, MARGIN, sy + 62 - 16, { width: sw, align: 'center' });
      } else {
        drawStampBlock(doc, layout, theme, {
          stampBoxY: doc.y,
          boxH: 62,
          primaryLabel: 'Cachet et signature',
          primaryBottomText: doctorName ?? issuer,
        });
      }

      // a cancelled invoice says so across the page
      if (invoice.status === 'CANCELLED') {
        const range = doc.bufferedPageRange();
        for (let i = range.start; i < range.start + range.count; i++) {
          doc.switchToPage(i);
          doc.save().opacity(0.07).rotate(-30, { origin: [page.width / 2, page.height / 2] })
            .font(fonts.bold).fontSize(96).fillColor('#BE123C')
            .text('ANNULÉE', 0, page.height / 2 - 50, { width: page.width, align: 'center', lineBreak: false })
            .restore();
        }
      }

      if (vis.footer !== false) {
        const footerText = hasValue(config.footerText) ? san(config.footerText!) : undefined;
        const range = doc.bufferedPageRange();
        for (let i = range.start; i < range.start + range.count; i++) {
          doc.switchToPage(i);
          doc.y = PAGE_H - 28 - 30;
          drawFooter(doc, layout, { refText: san(number), customText: footerText });
        }
      }
      doc.end();
    } catch (e) {
      this.logger.error(`Invoice PDF failed: ${(e as Error).message}`);
      doc.end();
      throw e;
    }
    return done;
  }
}
