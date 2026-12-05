import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { PDF_LOGO_CACHE } from 'src/common/pdf/pdf-theme.module';
import { DEFAULT_PALETTE, drawStampBlock, hasValue, san } from 'src/common/pdf/pdf-theme';
import { PrescriptionPrintConfigService } from 'src/prescription_print_config/prescription_print_config.service';
import { openDentalDoc } from './dental-pdf-common';
import { TreatmentPlanEntity } from './entity/treatment-plan.entity';

const PHASES: Record<number, string> = {
  1: 'Phase 1 · Urgence et assainissement',
  2: 'Phase 2 · Soins conservateurs',
  3: 'Phase 3 · Chirurgie et prothèse',
  4: 'Phase 4 · Maintenance et esthétique',
};
/** Devis number shown on the paper: stable for a plan. */
export const devisNumber = (plan: TreatmentPlanEntity) =>
  `DEV-${format(new Date(plan.createdAt), 'yyyy')}-${plan.id.slice(0, 6).toUpperCase()}`;

const money = (n: number) =>
  `${Math.round(n).toLocaleString('fr-FR').replace(/ | /g, ' ')} DA`;

/**
 * Dental treatment estimate (devis) on the dentist's letterhead: acts by phase with
 * teeth, fees, coverage and what the patient pays, then "Bon pour accord" for the patient.
 */
@Injectable()
export class DentalDevisPdfService {
  private readonly logger = new Logger(DentalDevisPdfService.name);

  constructor(
    private readonly printConfigService: PrescriptionPrintConfigService,
    private readonly dataSource: DataSource,
    @Inject(PDF_LOGO_CACHE) private readonly logoCache: Map<string, Buffer>,
  ) {}

  async generate(plan: TreatmentPlanEntity): Promise<Buffer> {
    const d = await openDentalDoc(
      { printConfig: this.printConfigService, dataSource: this.dataSource, logoCache: this.logoCache, logger: this.logger },
      { patientId: plan.patientId, doctorUserId: plan.createdBy, branchId: plan.branchId, title: `Devis ${devisNumber(plan)}` },
    );
    const { doc, theme, fonts, layout, doctorName } = d;
    const { height: PAGE_H, margin: MARGIN, contentW: CONTENT_W } = d.page;
    const branch = { commune: d.commune };
    const acts = (plan.procedures ?? []).filter((p: any) => p.status !== 'skipped');
    const total = acts.reduce((s: number, p: any) => s + Number(p.estimatedCost || 0), 0);
    const cover = acts.reduce((s: number, p: any) => s + Number(p.insuranceCoverage || 0), 0);
    try {
      const bottom = PAGE_H - MARGIN - 40;
      const ensure = (h: number) => {
        if (doc.y + h > bottom) { doc.addPage(); doc.y = MARGIN + 10; return true; }
        return false;
      };

      // title band
      const ty = doc.y;
      doc.roundedRect(MARGIN, ty, CONTENT_W, 40, 6).fillAndStroke(theme.accentLight, theme.accentMid);
      doc.fillColor(theme.accent).font(fonts.bold).fontSize(12).text('DEVIS DE SOINS DENTAIRES', MARGIN + 12, ty + 8, { width: CONTENT_W - 24 });
      doc.fillColor(DEFAULT_PALETTE.textMuted).font(fonts.regular).fontSize(8.5)
        .text(`${san(plan.title)}`, MARGIN + 12, ty + 24, { width: CONTENT_W / 2, lineBreak: false, ellipsis: true });
      doc.font(fonts.bold).fontSize(8.5).fillColor(DEFAULT_PALETTE.textDark)
        .text(`N° ${devisNumber(plan)}  ·  ${format(new Date(plan.createdAt), 'dd/MM/yyyy')}`, MARGIN + 12, ty + 15, { width: CONTENT_W - 24, align: 'right' });
      doc.y = ty + 40 + 14;

      // table
      const cols = [
        { key: 'teeth', label: 'Dent(s)', w: 62, align: 'left' as const },
        { key: 'act', label: 'Acte', w: CONTENT_W - 62 - 78 * 3, align: 'left' as const },
        { key: 'fee', label: 'Honoraires', w: 78, align: 'right' as const },
        { key: 'cover', label: 'Prise en charge', w: 78, align: 'right' as const },
        { key: 'rest', label: 'Reste à charge', w: 78, align: 'right' as const },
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
      const byPhase = new Map<number, any[]>();
      for (const p of acts) byPhase.set(Number(p.phase ?? 2), [...(byPhase.get(Number(p.phase ?? 2)) ?? []), p]);
      let zebra = false;
      for (const phase of [...byPhase.keys()].sort()) {
        if (ensure(40)) head();
        const py = doc.y;
        doc.rect(MARGIN, py, CONTENT_W, 16).fill('#F1F5F9');
        doc.font(fonts.bold).fontSize(7.5).fillColor(DEFAULT_PALETTE.textMuted).text(PHASES[phase] ?? `Phase ${phase}`, MARGIN + 6, py + 4.5, { width: CONTENT_W - 12 });
        doc.y = py + 16;
        for (const p of byPhase.get(phase)!) {
          const teeth: number[] = p.teeth?.length ? p.teeth : p.toothNumber ? [p.toothNumber] : [];
          const fee = Number(p.estimatedCost || 0), cov = Number(p.insuranceCoverage || 0);
          const cells: Record<string, string> = {
            teeth: teeth.length ? teeth.join(', ') : 'Bouche',
            act: san(p.procedureName) + (p.status === 'completed' ? '  (réalisé)' : ''),
            fee: money(fee),
            cover: cov ? money(cov) : '—',
            rest: money(fee - cov),
          };
          doc.font(fonts.regular).fontSize(8.5);
          const h = Math.max(18, doc.heightOfString(cells.act, { width: cols[1].w - 12 }) + 9, doc.heightOfString(cells.teeth, { width: cols[0].w - 12 }) + 9);
          if (ensure(h)) head();
          const ry = doc.y;
          if (zebra) doc.rect(MARGIN, ry, CONTENT_W, h).fill('#FAFBFC');
          zebra = !zebra;
          let x = MARGIN;
          for (const c of cols) {
            doc.font(c.key === 'teeth' || c.key === 'rest' ? fonts.bold : fonts.regular).fontSize(8.5).fillColor(DEFAULT_PALETTE.textDark)
              .text(cells[c.key], x + 6, ry + 5, { width: c.w - 12, align: c.align });
            x += c.w;
          }
          doc.moveTo(MARGIN, ry + h).lineTo(MARGIN + CONTENT_W, ry + h).lineWidth(0.5).strokeColor('#E2E8F0').stroke();
          doc.y = ry + h;
        }
      }

      // totals
      ensure(80);
      doc.y += 10;
      const bw = 230, bx = MARGIN + CONTENT_W - bw, by = doc.y;
      const line = (label: string, value: string, y: number, strong = false) => {
        doc.font(strong ? fonts.bold : fonts.regular).fontSize(strong ? 10 : 8.5).fillColor(strong ? theme.accent : DEFAULT_PALETTE.textMuted)
          .text(label, bx + 10, y, { width: bw - 120 });
        doc.text(value, bx + bw - 120, y, { width: 110, align: 'right' });
      };
      doc.roundedRect(bx, by, bw, 66, 6).lineWidth(0.8).strokeColor(theme.accentMid).stroke();
      line('Total des honoraires', money(total), by + 9);
      line('Prise en charge estimée', cover ? `− ${money(cover)}` : '—', by + 24);
      doc.moveTo(bx + 10, by + 40).lineTo(bx + bw - 10, by + 40).lineWidth(0.5).strokeColor('#E2E8F0').stroke();
      line('Reste à charge', money(total - cover), by + 46, true);
      doc.font(fonts.regular).fontSize(7.5).fillColor(DEFAULT_PALETTE.textLight)
        .text(
          'Devis valable trois mois. Les montants sont estimatifs et peuvent évoluer selon les constatations cliniques ; '
            + 'toute modification vous sera proposée avant d’être réalisée.',
          MARGIN, by + 6, { width: CONTENT_W - bw - 16 },
        );
      if (hasValue(plan.description)) {
        doc.font(fonts.regular).fontSize(8).fillColor(DEFAULT_PALETTE.textMuted)
          .text(san(plan.description), MARGIN, doc.y + 6, { width: CONTENT_W - bw - 16 });
      }
      doc.y = Math.max(doc.y, by + 66) + 16;

      // agreement + stamp, at the foot of the page (on a new page when the acts reach it)
      const signH = 12 + 70 + 16;
      ensure(signH);
      doc.y = Math.max(doc.y, bottom - signH);
      const commune = branch?.commune || '';
      doc.fillColor(DEFAULT_PALETTE.textDark).fontSize(8.5).font(fonts.regular)
        .text(`Fait ${hasValue(commune) ? `à ${san(commune)}, ` : ''}le ${format(new Date(), 'dd MMMM yyyy', { locale: fr })}`, MARGIN, doc.y);
      doc.y += 12;
      const consent = plan.patientConsented && plan.consentedAt ? `Accepté le ${format(new Date(plan.consentedAt), 'dd/MM/yyyy')}` : undefined;
      const sy = doc.y, sh = 70, sw = (CONTENT_W - 12) / 2;
      drawStampBlock(doc, layout, theme, {
        twoBoxes: true,
        stampBoxY: sy,
        boxH: sh,
        primaryLabel: 'Cachet et signature du praticien',
        secondaryLabel: 'Bon pour accord · signature du patient',
      });
      doc.font(fonts.bold).fontSize(8).fillColor(DEFAULT_PALETTE.textDark)
        .text(doctorName, MARGIN, sy + sh - 16, { width: sw, align: 'center' });
      if (consent) {
        doc.font(fonts.regular).fontSize(8).fillColor(theme.accent)
          .text(consent, MARGIN + sw + 12, sy + sh - 16, { width: sw, align: 'center' });
      }
      doc.y = sy + sh + 8;
      d.finish(devisNumber(plan));
    } catch (e) {
      this.logger.error(`Devis PDF failed: ${(e as Error).message}`);
      doc.end();
      throw e;
    }
    return d.done;
  }
}
