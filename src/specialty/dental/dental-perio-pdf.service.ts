import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { PDF_LOGO_CACHE } from 'src/common/pdf/pdf-theme.module';
import { DEFAULT_PALETTE, drawStampBlock, hasValue, san } from 'src/common/pdf/pdf-theme';
import { PrescriptionPrintConfigService } from 'src/prescription_print_config/prescription_print_config.service';
import { openDentalDoc } from './dental-pdf-common';
import { PERIO_TEETH } from './perio-teeth';
import { FURCATION_TEETH, perioSummary } from './perio';
import { PerioChartEntity } from './entity/perio-chart.entity';

type Face = 'buccal' | 'lingual';
type Arch = 'upper' | 'lower';
const UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
const GAP = 1.2;
const FURC_DEPTH: Record<string, number> = { U4: 8, U6: 4.2, U7: 4.8, U8: 5, L6: 3.4, L7: 4, L8: 4.5 };
const toothKey = (n: number) => `${n < 30 ? 'U' : 'L'}${n % 10}`;

// geometry in millimetres (same as the app's PerioPanel)
const LABEL_W = 26;
const ROW_H = 3.6;
const ROOT_SPACE = 18;
const CROWN_SPACE = 12.5;
const ROW_LABEL: Record<string, string> = { mob: 'Mobilité', fur: 'Furcation', bop: 'Saignement', cal: 'Perte d’attache', gm: 'Marge gingivale', pd: 'Profondeur' };

function layout(arch: Arch) {
  let x = 0;
  return (arch === 'upper' ? UPPER : LOWER).map((n) => {
    const key = toothKey(n);
    const t = PERIO_TEETH[key];
    const cx = x + t.w / 2;
    x += t.w + GAP;
    const q = Math.floor(n / 10);
    return { n, key, d: t.d, w: t.w, cx, dir: q === 1 || q === 4 ? 1 : -1, furcDepth: FURC_DEPTH[key] ?? 0 };
  });
}
type Laid = ReturnType<typeof layout>[number];
const siteX = (c: Laid, i: number) => c.cx + c.dir * [0.32, 0, -0.32][i] * c.w;

/** Height of a panel in mm. */
const panelHeight = (face: Face) => 5 + (face === 'buccal' ? 6 : 4) * ROW_H + 1 + ROOT_SPACE + CROWN_SPACE;

/**
 * Periodontal chart on paper: both faces of both arches with the gum margin and
 * the pocket bottoms drawn on the teeth, the measurements by site and a summary.
 */
@Injectable()
export class DentalPerioPdfService {
  private readonly logger = new Logger(DentalPerioPdfService.name);

  constructor(
    private readonly printConfigService: PrescriptionPrintConfigService,
    private readonly dataSource: DataSource,
    @Inject(PDF_LOGO_CACHE) private readonly logoCache: Map<string, Buffer>,
  ) {}

  async generate(chart: PerioChartEntity, previous?: PerioChartEntity | null): Promise<Buffer> {
    const d = await openDentalDoc(
      { printConfig: this.printConfigService, dataSource: this.dataSource, logoCache: this.logoCache, logger: this.logger },
      { patientId: chart.patientId, doctorUserId: chart.recordedBy, branchId: chart.branchId, title: 'Parodontogramme' },
    );
    const { doc, theme, fonts, layout: lay, doctorName } = d;
    const { margin: MARGIN, contentW: CONTENT_W } = d.page;
    const ref = `PERIO-${chart.id.slice(0, 8).toUpperCase()}`;
    try {
      // title + summary
      const ty = doc.y;
      doc.roundedRect(MARGIN, ty, CONTENT_W, 30, 6).fillAndStroke(theme.accentLight, theme.accentMid);
      doc.fillColor(theme.accent).font(fonts.bold).fontSize(11.5).text('PARODONTOGRAMME', MARGIN + 12, ty + 9, { width: CONTENT_W / 2 });
      doc.fillColor(DEFAULT_PALETTE.textDark).font(fonts.bold).fontSize(8.5)
        .text(`Sondage du ${format(new Date(chart.createdAt), 'dd/MM/yyyy')}`, MARGIN + 12, ty + 11, { width: CONTENT_W - 24, align: 'right' });
      doc.y = ty + 30 + 8;
      this.drawSummary(doc, d, chart, previous);

      const archW = Math.max(...(['upper', 'lower'] as Arch[]).map((a) => { const l = layout(a); return l[l.length - 1].cx + l[l.length - 1].w / 2; }));
      const k = CONTENT_W / (archW + LABEL_W + 1);
      const panel = (arch: Arch, face: Face, title: string) => {
        const top = doc.y;
        doc.save();
        doc.translate(MARGIN + LABEL_W * k, top);
        doc.scale(k);
        this.drawPanel(doc, fonts.regular, fonts.bold, chart, previous ?? null, arch, face, title);
        doc.restore();
        doc.y = top + panelHeight(face) * k + 4;
      };

      this.archTitle(doc, d, 'Maxillaire');
      panel('upper', 'buccal', 'Vestibulaire');
      panel('upper', 'lingual', 'Palatin');

      doc.addPage();
      doc.y = MARGIN + 6;
      this.archTitle(doc, d, 'Mandibule');
      panel('lower', 'lingual', 'Lingual');
      panel('lower', 'buccal', 'Vestibulaire');

      // legend
      const ly = doc.y + 4;
      const item = (x: number, draw: () => void, label: string) => {
        draw();
        doc.font(fonts.regular).fontSize(7.5).fillColor(DEFAULT_PALETTE.textMuted).text(label, x + 18, ly - 3, { lineBreak: false });
      };
      item(MARGIN, () => doc.moveTo(MARGIN, ly).lineTo(MARGIN + 14, ly).lineWidth(1.2).strokeColor('#2563EB').stroke(), 'Marge gingivale');
      item(MARGIN + 110, () => doc.moveTo(MARGIN + 110, ly).lineTo(MARGIN + 124, ly).lineWidth(1.2).strokeColor('#DC2626').stroke(), 'Fond de poche');
      item(MARGIN + 210, () => doc.circle(MARGIN + 217, ly, 2.6).fill('#DC2626'), 'Saignement au sondage');
      if (previous) item(MARGIN + 340, () => doc.moveTo(MARGIN + 340, ly).lineTo(MARGIN + 354, ly).lineWidth(1).dash(2, { space: 1.5 }).strokeColor('#94A3B8').stroke().undash(), `Sondage du ${format(new Date(previous.createdAt), 'dd/MM/yyyy')}`);
      doc.y = ly + 14;

      if (hasValue(chart.notes)) {
        doc.font(fonts.bold).fontSize(8.5).fillColor(DEFAULT_PALETTE.textDark).text('Observations', MARGIN, doc.y);
        doc.font(fonts.regular).fontSize(8.5).fillColor(DEFAULT_PALETTE.textDark).text(san(chart.notes), MARGIN, doc.y + 2, { width: CONTENT_W });
        doc.y += 8;
      }
      const bottom = d.page.height - MARGIN - 40;
      if (doc.y + 95 > bottom) { doc.addPage(); doc.y = MARGIN + 10; }
      doc.y = Math.max(doc.y, bottom - 95);
      doc.fillColor(DEFAULT_PALETTE.textDark).fontSize(8.5).font(fonts.regular)
        .text(`Fait ${hasValue(d.commune) ? `à ${san(d.commune)}, ` : ''}le ${format(new Date(chart.createdAt), 'dd MMMM yyyy', { locale: fr })}`, MARGIN, doc.y);
      doc.y += 12;
      drawStampBlock(doc, lay, theme, { stampBoxY: doc.y, boxH: 60, primaryLabel: 'Cachet et signature du praticien', primaryBottomText: doctorName });
      d.finish(ref);
    } catch (e) {
      this.logger.error(`Perio PDF failed: ${(e as Error).message}`);
      doc.end();
      throw e;
    }
    return d.done;
  }

  private archTitle(doc: PDFKit.PDFDocument, d: Awaited<ReturnType<typeof openDentalDoc>>, label: string) {
    const y = doc.y;
    doc.font(d.fonts.bold).fontSize(9.5).fillColor(d.theme.accent).text(label.toUpperCase(), d.page.margin, y, { characterSpacing: 0.6 });
    doc.moveTo(d.page.margin + 90, y + 5).lineTo(d.page.margin + d.page.contentW, y + 5).lineWidth(0.5).strokeColor(d.theme.accentMid).stroke();
    doc.y = y + 16;
  }

  private drawSummary(doc: PDFKit.PDFDocument, d: Awaited<ReturnType<typeof openDentalDoc>>, chart: PerioChartEntity, previous?: PerioChartEntity | null) {
    const s = perioSummary(chart as any);
    const p = previous ? perioSummary(previous as any) : null;
    const stage = { none: 'Pas de parodontite', I: 'Stade I', II: 'Stade II', III: 'Stade III–IV' } as const;
    const delta = (a: number | null, b: number | null | undefined, unit = '') => {
      if (a === null || b === null || b === undefined) return '';
      const x = Math.round((a - b) * 10) / 10;
      return x === 0 ? '=' : `${x > 0 ? '+' : ''}${String(x).replace('.', ',')}${unit}`;
    };
    const v = (x: number | null, unit = '') => (x === null ? '—' : `${String(x).replace('.', ',')}${unit}`);
    const cells = [
      { label: 'Dents sondées', value: String(s.teeth), delta: '' },
      { label: 'Profondeur moyenne', value: v(s.meanPd, ' mm'), delta: delta(s.meanPd, p?.meanPd) },
      { label: 'Sites ≥ 4 mm', value: v(s.pct4, ' %'), delta: delta(s.pct4, p?.pct4, ' %') },
      { label: 'Saignement', value: v(s.bopPct, ' %'), delta: delta(s.bopPct, p?.bopPct, ' %') },
      { label: 'Perte d’attache max.', value: v(s.maxCal, ' mm'), delta: delta(s.maxCal, p?.maxCal) },
      { label: 'Stade (indicatif)', value: s.stageHint ? stage[s.stageHint] : '—', delta: '' },
    ];
    const { margin: M, contentW: W } = d.page;
    const gap = 6, w = (W - gap * (cells.length - 1)) / cells.length, y = doc.y, h = 36;
    cells.forEach((c, i) => {
      const x = M + i * (w + gap);
      doc.roundedRect(x, y, w, h, 5).lineWidth(0.6).strokeColor('#E2E8F0').stroke();
      doc.font(d.fonts.regular).fontSize(6.8).fillColor(DEFAULT_PALETTE.textMuted).text(c.label, x + 7, y + 6, { width: w - 14, lineBreak: false });
      doc.font(d.fonts.bold).fontSize(10.5).fillColor(DEFAULT_PALETTE.textDark).text(c.value, x + 7, y + 17, { width: w - 14, lineBreak: false });
      if (c.delta && c.delta !== '=') {
        doc.font(d.fonts.bold).fontSize(7).fillColor(c.delta.startsWith('+') ? '#DC2626' : '#16A34A')
          .text(c.delta, x + 7, y + 19.5, { width: w - 14, align: 'right', lineBreak: false });
      }
    });
    if (p && previous) {
      doc.font(d.fonts.regular).fontSize(6.8).fillColor(DEFAULT_PALETTE.textLight)
        .text(`Évolution par rapport au sondage du ${format(new Date(previous.createdAt), 'dd/MM/yyyy')}`, M, y + h + 3, { width: W, align: 'right' });
    }
    doc.y = y + h + 16;
  }

  /** One face of one arch, in millimetres (the caller translates and scales). */
  private drawPanel(doc: PDFKit.PDFDocument, regular: string, bold: string, chart: PerioChartEntity, previous: PerioChartEntity | null, arch: Arch, face: Face, title: string) {
    const teeth = layout(arch);
    const width = teeth[teeth.length - 1].cx + teeth[teeth.length - 1].w / 2;
    const charted = new Set(Object.keys(chart.pocketDepths ?? {}).map(Number));
    const missing = (n: number) => !charted.has(n);
    const pd = (n: number, i: number): number | null => chart.pocketDepths?.[n]?.[face]?.[i] ?? null;
    const gm = (n: number, i: number): number | null => chart.recession?.[n]?.[face]?.[i] ?? null;
    const bop = (n: number, i: number) => !!chart.bleedingOnProbing?.[n]?.[face]?.[i];

    const rowsBase = face === 'buccal' ? ['mob', 'fur', 'bop', 'cal', 'gm', 'pd'] : ['bop', 'cal', 'gm', 'pd'];
    const rows = arch === 'upper' ? rowsBase : [...rowsBase].reverse();
    const s = arch === 'upper' ? -1 : 1;
    const rowsTop = arch === 'upper' ? 5 : CROWN_SPACE + ROOT_SPACE + 1;
    const rowY = (r: number) => rowsTop + r * ROW_H;
    const numY = arch === 'upper' ? 0.6 : rowsTop + rows.length * ROW_H + 0.8;
    const cej = arch === 'upper' ? rowsTop + rows.length * ROW_H + 1 + ROOT_SPACE : CROWN_SPACE + 0.5;
    const text = (str: string, x: number, y: number, size: number, color: string, isBold = false, w = 6) =>
      doc.font(isBold ? bold : regular).fontSize(size).fillColor(color).text(str, x - w / 2, y, { width: w, align: 'center', lineBreak: false });

    // tooth numbers
    for (const c of teeth) text(String(c.n), c.cx, numY, 2.5, missing(c.n) ? '#CBD5E1' : '#334155', true, c.w);

    // rows
    rows.forEach((row, r) => {
      doc.rect(-LABEL_W, rowY(r), width + LABEL_W + 1, ROW_H).fill(r % 2 ? '#FFFFFF' : '#F8FAFC');
      doc.font(regular).fontSize(1.9).fillColor('#64748B').text(ROW_LABEL[row], -LABEL_W + 1, rowY(r) + 0.95, { width: LABEL_W - 2, lineBreak: false });
      for (const c of teeth) {
        if (missing(c.n)) continue;
        const ty = rowY(r) + 0.85;
        if (row === 'mob') {
          const m = chart.mobility?.[c.n] ?? 0;
          text(String(m), c.cx, ty, 2.1, m > 0 ? '#B45309' : '#CBD5E1', m > 0);
        } else if (row === 'fur') {
          if (!FURCATION_TEETH.has(c.n)) continue;
          const f = chart.furcation?.[c.n] ?? 0;
          text(f > 0 ? 'I'.repeat(f) : '–', c.cx, ty, 2.1, f > 0 ? '#7C3AED' : '#CBD5E1', true);
        } else {
          for (const i of [0, 1, 2]) {
            const x = siteX(c, i);
            if (row === 'bop') {
              doc.circle(x, rowY(r) + ROW_H / 2, 0.8).lineWidth(0.2).fillAndStroke(bop(c.n, i) ? '#DC2626' : '#FFFFFF', bop(c.n, i) ? '#DC2626' : '#CBD5E1');
            } else if (row === 'cal') {
              const p = pd(c.n, i);
              if (p !== null) text(String(Math.max(0, p + (gm(c.n, i) ?? 0))), x, ty, 1.9, '#94A3B8');
            } else if (row === 'gm') {
              const g = gm(c.n, i) ?? 0;
              text(String(g), x, ty, 2.1, g ? '#2563EB' : '#CBD5E1', !!g);
            } else {
              const p = pd(c.n, i);
              text(p === null ? '·' : String(p), x, ty, 2.1, p === null ? '#CBD5E1' : p >= 6 ? '#B91C1C' : p >= 4 ? '#DC2626' : '#334155', p !== null && p >= 4);
            }
          }
        }
      }
    });

    // mm grid
    for (let mm = 0; mm <= 15; mm++) {
      doc.moveTo(0, cej + s * mm).lineTo(width, cej + s * mm).lineWidth(mm % 5 ? 0.12 : 0.18).strokeColor(mm % 5 ? '#EEF2F7' : '#E2E8F0').stroke();
    }
    // teeth
    for (const c of teeth) {
      doc.save();
      doc.translate(c.cx, cej).scale(-c.dir, arch === 'upper' ? 1 : -1);
      if (missing(c.n)) doc.opacity(0.14);
      doc.save();
      doc.path(c.d).clip();
      const root = doc.linearGradient(0, -20, 0, 0); root.stop(0, '#E4D2B0').stop(1, '#EFE3CC');
      doc.rect(-8, -20, 16, 20).fill(root);
      const enamel = doc.linearGradient(0, 0, 0, 14); enamel.stop(0, '#F7F3EA').stop(1, '#FFFFFF');
      doc.rect(-8, 0, 16, 14).fill(enamel);
      doc.moveTo(-8, 0).quadraticCurveTo(0, -1.1, 8, 0).lineWidth(0.16).strokeColor('#C9B48F').stroke();
      doc.restore();
      doc.path(c.d).lineWidth(0.2).strokeColor('#9C8A75').stroke();
      doc.restore();
    }
    // furcation markers
    if (face === 'buccal') {
      for (const c of teeth) {
        const f = chart.furcation?.[c.n] ?? 0;
        if (missing(c.n) || f <= 0) continue;
        const y = cej + s * c.furcDepth;
        doc.polygon([c.cx - 0.9, y], [c.cx, y + s * 1.3], [c.cx + 0.9, y]).lineWidth(0.25).fillAndStroke(f >= 2 ? '#7C3AED' : '#FFFFFF', '#7C3AED');
      }
    }
    // pocket lines
    const lines = (ch: PerioChartEntity) => {
      const done = new Set(Object.keys(ch.pocketDepths ?? {}).map(Number));
      const out: { x: number; gm: number; pd: number }[][] = [];
      let cur: { x: number; gm: number; pd: number }[] = [];
      for (const c of teeth) {
        const v = ch.pocketDepths?.[c.n]?.[face];
        if (!done.has(c.n) || !v || v.every((x: any) => x === null)) { if (cur.length) out.push(cur); cur = []; continue; }
        cur.push(...[0, 1, 2].filter((i) => v[i] !== null).map((i) => {
          const gy = cej + s * (ch.recession?.[c.n]?.[face]?.[i] ?? 0);
          return { x: siteX(c, i), gm: gy, pd: gy + s * v[i] };
        }).sort((a, b) => a.x - b.x));
      }
      if (cur.length) out.push(cur);
      return out;
    };
    const poly = (pts: [number, number][]) => { doc.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) doc.lineTo(p[0], p[1]); };
    if (previous) {
      for (const run of lines(previous)) {
        poly(run.map((p) => [p.x, p.pd]));
        doc.lineWidth(0.3).dash(0.8, { space: 0.6 }).strokeColor('#94A3B8').stroke();
        doc.undash();
      }
    }
    for (const run of lines(chart)) {
      doc.save();
      doc.polygon(...run.map((p) => [p.x, p.gm] as [number, number]), ...[...run].reverse().map((p) => [p.x, p.pd] as [number, number]));
      doc.fillOpacity(0.16).fill('#EF4444');
      doc.restore();
      poly(run.map((p) => [p.x, p.gm])); doc.lineWidth(0.35).lineJoin('round').strokeColor('#2563EB').stroke();
      poly(run.map((p) => [p.x, p.pd])); doc.lineWidth(0.35).lineJoin('round').strokeColor('#DC2626').stroke();
    }
    doc.font(bold).fontSize(2.3).fillColor('#334155').text(title, -LABEL_W + 1, cej + s * 7 - 1.2, { width: LABEL_W - 2, lineBreak: false });
  }
}
