import { Inject, Injectable, Logger } from '@nestjs/common';
import * as PDFDocument from 'pdfkit';
import { DataSource } from 'typeorm';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { embedFonts } from 'src/common/pdf/pdf-fonts';
import { PDF_LOGO_CACHE } from 'src/common/pdf/pdf-theme.module';
import {
  DEFAULT_PALETTE,
  HeaderContext,
  LayoutCtx,
  PAGE_SIZES,
  buildThemeFromConfig,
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
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { InvoiceEntity } from './entity/invoice.entity';
import { BillingPaymentEntity } from './entity/payment.entity';
import { FACILITY_LINE, METHOD, amountInWords, money } from './invoice-pdf.service';
import { cents } from './billing.service';

/** Receipt number printed on the paper: stable for a payment. */
export const receiptNumber = (p: { id: string; paidAt: Date | string }) =>
  `REC-${format(new Date(p.paidAt), 'yyyy')}-${p.id.slice(0, 6).toUpperCase()}`;

type Size = 'A4' | 'A5';

/**
 * Payment receipt ("reçu de paiement", A5) and the day's cash closing ("clôture de caisse",
 * A4), on the same paper as the invoice.
 */
@Injectable()
export class ReceiptPdfService {
  private readonly logger = new Logger(ReceiptPdfService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly printConfigService: PrescriptionPrintConfigService,
    @Inject(PDF_LOGO_CACHE) private readonly logoCache: Map<string, Buffer>,
  ) {}

  /** Letterhead of the facility (or of the doctor for a practice), optional patient bar. */
  private async openPaper(o: { clinicId: string; branchId?: string | null; doctorId?: string | null; size: Size; title: string; patientName?: string }) {
    const ds = this.dataSource;
    const doctor = o.doctorId ? await ds.getRepository(DoctorEntity).findOne({ where: { id: o.doctorId }, relations: ['user'] }) : null;
    const clinic = await ds.getRepository(ClinicEntity).findOne({ where: { id: o.clinicId } });
    const branch = o.branchId ? await ds.getRepository(ClinicBranchEntity).findOne({ where: { id: o.branchId } }).catch(() => null) : null;
    const config = await this.printConfigService.findEffectiveConfigWithOverride(doctor?.id ?? null);
    const vis = config.fieldMap as unknown as Record<string, boolean>;
    const theme = buildThemeFromConfig(config);
    const fonts = resolveFontSet(config);
    const page = PAGE_SIZES[o.size];
    const layout: LayoutCtx = { margin: page.margin, contentW: page.contentW, fonts };
    const logoUrl = config.logoUrl || branch?.logoImageUrl || clinic?.logoImageUrl;
    const logo = config.showLogo !== false && logoUrl ? await resolveLogoBuffer(logoUrl, this.logoCache, this.logger) : null;
    const letterhead = config.letterheadImageUrl ? await resolveLogoBuffer(config.letterheadImageUrl, this.logoCache, this.logger) : null;
    const phone = branch?.phoneNumber || (await facilityMainPhone(ds, clinic?.id).catch(() => null)) || '';
    const doctorName = doctor?.user ? `Dr. ${san(doctor.user.firstName)} ${san(doctor.user.lastName)}` : null;
    const issuer = san(branch?.name || clinic?.name || 'Établissement de santé');

    const doc = embedFonts(new PDFDocument({
      size: [page.width, page.height],
      margins: { top: page.margin, bottom: page.margin, left: page.margin, right: page.margin },
      bufferPages: true,
      info: { Title: o.title, Author: issuer },
    }));
    const chunks: Buffer[] = [];
    const done = new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (c) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });
    if (letterhead) drawLetterhead(doc, letterhead, page.width, page.height, this.logger);
    if (vis.header !== false) {
      const header: HeaderContext = {
        clinicName: issuer,
        contactLine: [san(branch?.address || ''), phone ? `Tél : ${san(phone)}` : ''].filter(Boolean).join('  ·  '),
        doctorLine: doctorName ?? FACILITY_LINE[clinic?.facilityType ?? 'CLINIC'] ?? FACILITY_LINE.CLINIC,
        ordreNumber: doctor?.ordreNumber ?? null,
      };
      await drawHeader(doc, layout, theme, header, logo, config, this.logger);
    }
    if (o.patientName && vis.patientBar !== false) drawPatientBar(doc, layout, theme, { patientName: san(o.patientName), barHeight: 22 });
    const footerText = hasValue(config.footerText) ? san(config.footerText!) : undefined;
    return {
      doc, done, theme, fonts, layout, page, issuer, doctorName, commune: branch?.commune || '',
      finish: (refText: string) => {
        if (vis.footer !== false) {
          const range = doc.bufferedPageRange();
          for (let i = range.start; i < range.start + range.count; i++) {
            doc.switchToPage(i);
            doc.y = page.height - 28 - 30;
            drawFooter(doc, layout, { refText, customText: footerText });
          }
        }
        doc.end();
      },
    };
  }

  private titleBand(p: Awaited<ReturnType<ReceiptPdfService['openPaper']>>, title: string, sub: string, right: string, rightSub?: string) {
    const { doc, theme, fonts, page } = p;
    const M = page.margin, W = page.contentW;
    const ty = doc.y;
    doc.roundedRect(M, ty, W, 40, 6).fillAndStroke(theme.accentLight, theme.accentMid);
    doc.fillColor(theme.accent).font(fonts.bold).fontSize(12).text(title, M + 12, ty + 8, { width: W / 2, lineBreak: false });
    doc.fillColor(DEFAULT_PALETTE.textMuted).font(fonts.regular).fontSize(8).text(sub, M + 12, ty + 24, { width: W / 2, lineBreak: false, ellipsis: true });
    doc.font(fonts.bold).fontSize(8.5).fillColor(DEFAULT_PALETTE.textDark).text(right, M + 12, ty + 9, { width: W - 24, align: 'right' });
    if (rightSub) doc.font(fonts.regular).fontSize(8).fillColor(DEFAULT_PALETTE.textMuted).text(rightSub, M + 12, ty + 24, { width: W - 24, align: 'right' });
    doc.y = ty + 40 + 12;
  }

  private watermark(p: { doc: PDFKit.PDFDocument; fonts: { bold: string }; page: { width: number; height: number } }, text: string) {
    const { doc, fonts, page } = p;
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.save().opacity(0.08).rotate(-30, { origin: [page.width / 2, page.height / 2] })
        .font(fonts.bold).fontSize(page.width / 6).fillColor('#BE123C')
        .text(text, 0, page.height / 2 - page.width / 12, { width: page.width, align: 'center', lineBreak: false })
        .restore();
    }
  }

  // ─── Receipt ────────────────────────────────────────────────────────────────

  async receipt(invoice: InvoiceEntity, payment: BillingPaymentEntity): Promise<Buffer> {
    const ds = this.dataSource;
    const patient = invoice.patientId ? await ds.getRepository(PatientEntity).findOne({ where: { id: invoice.patientId } }) : null;
    const patientName = patient ? `${patient.firstName || ''} ${patient.lastName || ''}`.trim() : invoice.patientName || '';
    const [cashier] = payment.createdById
      ? await ds.query(`SELECT TRIM(CONCAT("firstName", ' ', "lastName")) AS name FROM "user" WHERE id = $1`, [payment.createdById])
      : [];
    // paid up to and including this payment (later ones are not on this receipt)
    const [row] = await ds.query(
      `SELECT COALESCE(SUM(amount), 0) AS paid FROM billing_payment
        WHERE invoice_id = $1 AND status IN ('COMPLETED', 'REFUNDED', 'PARTIALLY_REFUNDED')
          -- this payment itself (JS dates lose the microseconds Postgres keeps) and the ones before
          AND (id = $3 OR paid_at < $2)`,
      [invoice.id, payment.paidAt, payment.id],
    );
    const paidSoFar = Number(row?.paid ?? 0);
    const rest = Math.max(0, (cents(invoice.totalAmount) - cents(paidSoFar)) / 100);
    const number = receiptNumber(payment);

    const p = await this.openPaper({ clinicId: invoice.clinicId, branchId: invoice.branchId, doctorId: invoice.doctorId, size: 'A5', title: `Reçu ${number}`, patientName });
    const { doc, fonts, theme, page } = p;
    const M = page.margin, W = page.contentW;
    try {
      this.titleBand(p, 'REÇU DE PAIEMENT', `Facture N° ${san(invoice.invoiceNumber || '—')}`, `N° ${number}`, format(new Date(payment.paidAt), 'dd/MM/yyyy  HH:mm'));

      // the amount, big, with words
      const by = doc.y;
      doc.roundedRect(M, by, W, 58, 6).fill(theme.accentLight);
      doc.font(fonts.regular).fontSize(8).fillColor(DEFAULT_PALETTE.textMuted).text('Montant reçu', M + 12, by + 9);
      doc.font(fonts.bold).fontSize(20).fillColor(theme.accent).text(money(Number(payment.amount)), M + 12, by + 20, { width: W - 24 });
      doc.font(fonts.regular).fontSize(7.5).fillColor(DEFAULT_PALETTE.textDark)
        .text(`${amountInWords(Number(payment.amount)).replace(/^./, (c) => c.toUpperCase())}.`, M + 12, by + 43, { width: W - 24, lineBreak: false, ellipsis: true });
      doc.y = by + 58 + 12;

      const rows: [string, string, boolean?][] = [
        ['Mode de paiement', METHOD[payment.method] ?? payment.method],
      ];
      if (hasValue(payment.reference)) rows.push(['Référence', san(payment.reference!)]);
      if (payment.cashReceived != null && cents(payment.cashReceived) > cents(payment.amount)) {
        rows.push(['Espèces remises', money(Number(payment.cashReceived))]);
        rows.push(['Monnaie rendue', money((cents(payment.cashReceived) - cents(payment.amount)) / 100), true]);
      }
      rows.push(['Total de la facture', money(Number(invoice.totalAmount))]);
      rows.push(['Réglé à ce jour', money(paidSoFar)]);
      rows.push(['Reste à payer', money(rest), true]);
      for (const [label, value, strong] of rows) {
        const y = doc.y;
        doc.font(fonts.regular).fontSize(8.5).fillColor(DEFAULT_PALETTE.textMuted).text(label, M, y, { width: W / 2 });
        doc.font(strong ? fonts.bold : fonts.regular).fontSize(8.5)
          .fillColor(label === 'Reste à payer' ? (rest > 0 ? '#BE123C' : '#047857') : DEFAULT_PALETTE.textDark)
          .text(value, M + W / 2, y, { width: W / 2, align: 'right' });
        doc.moveTo(M, y + 15).lineTo(M + W, y + 15).lineWidth(0.5).strokeColor('#E2E8F0').stroke();
        doc.y = y + 20;
      }
      if (cashier?.name) {
        doc.font(fonts.regular).fontSize(7.5).fillColor(DEFAULT_PALETTE.textMuted).text(`Encaissé par ${san(cashier.name)}`, M, doc.y + 2, { width: W });
      }
      if (payment.status === 'CANCELLED' && hasValue(payment.cancelReason)) {
        doc.font(fonts.regular).fontSize(8).fillColor('#BE123C').text(`Paiement annulé : ${san(payment.cancelReason!)}`, M, doc.y + 4, { width: W });
      }

      // stamp at the foot of the page
      const bottom = page.height - M - 40;
      const signH = 12 + 54 + 10;
      if (doc.y + signH > bottom) { doc.addPage(); doc.y = M + 10; }
      doc.y = Math.max(doc.y + 8, bottom - signH);
      doc.fillColor(DEFAULT_PALETTE.textDark).fontSize(8).font(fonts.regular)
        .text(`Fait ${hasValue(p.commune) ? `à ${san(p.commune)}, ` : ''}le ${format(new Date(payment.paidAt), 'dd MMMM yyyy', { locale: fr })}`, M, doc.y);
      doc.y += 12;
      drawStampBlock(doc, p.layout, theme, { stampBoxY: doc.y, boxH: 54, primaryLabel: 'Cachet et signature', primaryBottomText: p.doctorName ?? p.issuer });
      if (payment.status === 'CANCELLED') this.watermark(p, 'ANNULÉ');
      p.finish(number);
    } catch (e) {
      this.logger.error(`Receipt PDF failed: ${(e as Error).message}`);
      doc.end();
      throw e;
    }
    return p.done;
  }

  // ─── Cash closing ───────────────────────────────────────────────────────────

  async cashDay(clinicId: string, branchId: string | null, day: any, printedBy?: string): Promise<Buffer> {
    const dateLabel = format(new Date(`${day.date}T12:00:00`), 'EEEE dd MMMM yyyy', { locale: fr });
    const p = await this.openPaper({ clinicId, branchId, size: 'A4', title: `Clôture de caisse ${day.date}` });
    const { doc, fonts, theme, page } = p;
    const M = page.margin, W = page.contentW;
    const bottom = page.height - M - 40;
    const ensure = (h: number) => { if (doc.y + h > bottom) { doc.addPage(); doc.y = M + 10; return true; } return false; };
    try {
      this.titleBand(p, 'CLÔTURE DE CAISSE', dateLabel.replace(/^./, (c) => c.toUpperCase()), `${day.totals.count} encaissement(s)`, printedBy ? `Éditée par ${san(printedBy)}` : undefined);

      // KPI cards
      const t = day.totals;
      const other = Math.max(0, (cents(t.received) - cents(t.cash) - cents(t.byMethod.CARD ?? 0)) / 100);
      const cards: [string, string, string?][] = [
        ['Total encaissé', money(t.received), theme.accent],
        ['Espèces', money(t.cash)],
        ['Carte (TPE)', money(t.byMethod.CARD ?? 0)],
        ['Autres moyens', money(other)],
        ['Remboursements', t.refunded ? `− ${money(t.refunded)}` : '—'],
        ['Net du jour', money(t.net), theme.accent],
      ];
      const cw = (W - 5 * 8) / 6, cy = doc.y;
      cards.forEach(([label, value, color], i) => {
        const x = M + i * (cw + 8);
        doc.roundedRect(x, cy, cw, 46, 5).lineWidth(0.8).strokeColor(color ? theme.accentMid : '#E2E8F0').stroke();
        doc.font(fonts.regular).fontSize(7).fillColor(DEFAULT_PALETTE.textMuted).text(label, x + 7, cy + 8, { width: cw - 14, lineBreak: false });
        doc.font(fonts.bold).fontSize(9.5).fillColor(color ?? DEFAULT_PALETTE.textDark).text(value, x + 7, cy + 24, { width: cw - 14, lineBreak: false });
      });
      doc.y = cy + 46 + 16;

      const table = (title: string, cols: { label: string; w: number; align?: 'left' | 'right' | 'center' }[], rows: { cells: string[]; muted?: boolean }[], empty: string) => {
        ensure(50);
        doc.font(fonts.bold).fontSize(8).fillColor(DEFAULT_PALETTE.textMuted).text(title.toUpperCase(), M, doc.y, { characterSpacing: 0.4 });
        doc.y += 4;
        const head = () => {
          const y = doc.y;
          doc.rect(M, y, W, 17).fill(theme.accent);
          let x = M;
          doc.font(fonts.bold).fontSize(7.5).fillColor('#FFFFFF');
          for (const c of cols) { doc.text(c.label, x + 5, y + 5, { width: c.w - 10, align: c.align ?? 'left', lineBreak: false }); x += c.w; }
          doc.y = y + 17;
        };
        head();
        if (!rows.length) {
          doc.font(fonts.regular).fontSize(8).fillColor(DEFAULT_PALETTE.textLight).text(empty, M + 5, doc.y + 5);
          doc.y += 20;
        }
        rows.forEach((r, k) => {
          if (ensure(17)) head();
          const y = doc.y;
          if (k % 2) doc.rect(M, y, W, 17).fill('#FAFBFC');
          let x = M;
          cols.forEach((c, i) => {
            doc.font(i === cols.length - 1 ? fonts.bold : fonts.regular).fontSize(8)
              .fillColor(r.muted ? DEFAULT_PALETTE.textLight : DEFAULT_PALETTE.textDark)
              .text(r.cells[i] ?? '', x + 5, y + 5, { width: c.w - 10, align: c.align ?? 'left', lineBreak: false, ellipsis: true });
            x += c.w;
          });
          if (r.muted) doc.moveTo(M + 4, y + 9).lineTo(M + W - 4, y + 9).lineWidth(0.5).strokeColor('#CBD5E1').stroke();
          doc.y = y + 17;
        });
        doc.y += 14;
      };

      table('Par caissier', [{ label: 'Caissier(e)', w: W - 200 }, { label: 'Encaissements', w: 100, align: 'center' }, { label: 'Montant', w: 100, align: 'right' }],
        day.byCashier.map((c: any) => ({ cells: [san(c.cashier), String(c.count), money(c.total)] })), 'Aucun encaissement');

      table('Détail des encaissements',
        [{ label: 'Heure', w: 44 }, { label: 'Facture', w: 92 }, { label: 'Patient', w: W - 44 - 92 - 92 - 80 - 84 }, { label: 'Mode', w: 92 }, { label: 'Caissier', w: 80 }, { label: 'Montant', w: 84, align: 'right' }],
        day.payments.map((r: any) => ({
          muted: r.status === 'CANCELLED',
          cells: [format(new Date(r.paidAt), 'HH:mm'), san(r.invoiceNumber || '—'), san(r.patient || '—'),
            (METHOD[r.method] ?? r.method) + (r.status === 'CANCELLED' ? ' · annulé' : ''), san(r.cashier || '—'), money(r.amount)],
        })),
        'Aucun encaissement ce jour');

      if (day.unpaid.length) {
        table('Factures du jour restant à encaisser',
          [{ label: 'Facture', w: 100 }, { label: 'Patient', w: W - 100 - 90 - 90 }, { label: 'Total', w: 90, align: 'right' }, { label: 'Reste dû', w: 90, align: 'right' }],
          day.unpaid.map((u: any) => ({ cells: [san(u.invoiceNumber || 'Brouillon'), san(u.patient || '—'), money(u.total), money(u.due)] })), '');
      }

      // counted cash vs expected, signatures, at the foot of the page
      const signH = 30 + 12 + 56 + 10;
      ensure(signH);
      doc.y = Math.max(doc.y, bottom - signH);
      const y = doc.y;
      doc.font(fonts.regular).fontSize(8.5).fillColor(DEFAULT_PALETTE.textDark)
        .text(`Espèces attendues en caisse : ${money(t.cash)}`, M, y)
        .text('Espèces comptées : ______________________   Écart : ______________', M, y + 14);
      doc.y = y + 30 + 12;
      drawStampBlock(doc, p.layout, theme, { twoBoxes: true, stampBoxY: doc.y, boxH: 56, primaryLabel: 'Caissier(e)', secondaryLabel: 'Responsable' });
      p.finish(`CAISSE-${day.date}`);
    } catch (e) {
      this.logger.error(`Cash day PDF failed: ${(e as Error).message}`);
      doc.end();
      throw e;
    }
    return p.done;
  }
}
