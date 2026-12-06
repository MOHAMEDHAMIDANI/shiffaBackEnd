import { Inject, Injectable, Logger, NotFoundException, Optional, forwardRef } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as PDFDocument from 'pdfkit';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { PDF_LOGO_CACHE } from 'src/common/pdf/pdf-theme.module';
import {
  PAGE_SIZES,
  DEFAULT_PALETTE,
  HeaderContext,
  LayoutCtx,
  buildThemeFromConfig,
  calcAge,
  drawFooter,
  drawHeader,
  drawLetterhead,
  drawPatientBar,
  drawSectionTitle,
  drawStampBlock,
  hasValue,
  resolveFontSet,
  resolveLogoBuffer,
  san,
  sanClinical,
} from 'src/common/pdf/pdf-theme';
import { embedFonts } from 'src/common/pdf/pdf-fonts';
import { PrescriptionPrintConfigService } from 'src/prescription_print_config/prescription_print_config.service';
import { facilityMainPhone } from 'src/common/utils/facility-phone';
import { specialtyPractitioner } from '../catalog/specialty-catalog.service';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { formatScalar, formatValue } from './record-types/engine';
import { MedicalDocumentService } from 'src/medical_document/medical_document.service';
import { drawJointChart, jointChartHeight } from './joint-chart.pdf';
import type { BilateralField, RecordTypeDef } from './record-types/types';

type Page = (typeof PAGE_SIZES)['A5'];

/** Groups of the body: each section's right/left pairs and its other lines. */
/**
 * Scores shown beside a joint chart: computed values that have an activity
 * level ("<key>Level"), and the joint counts the chart already gives. They are
 * left out of the body.
 */
function jointPanel(rec: RecordPrintInput) {
  const def = rec.def;
  if (!def.fields.some((f) => f.type === 'joints')) return { scores: [], keys: new Set<string>() };
  const computed = def.computed ?? [];
  const leveled = computed.filter((c) => computed.some((l) => l.key === `${c.key}Level`));
  const keys = new Set<string>(['tjc', 'sjc']);
  const scores = leveled
    .filter((c) => rec.values[c.key] != null)
    .map((c) => {
      keys.add(c.key).add(`${c.key}Level`);
      return {
        label: c.label.fr,
        value: formatValue(def, c.key, rec.values, 'fr'),
        level: rec.values[`${c.key}Level`] ?? null,
        levelText: formatValue(def, `${c.key}Level`, rec.values, 'fr') || null,
      };
    });
  // a level without its value (score not computable) is still not repeated below
  for (const c of leveled) keys.add(c.key).add(`${c.key}Level`);
  return { scores, keys };
}

function bodyGroups(rec: RecordPrintInput) {
  const def = rec.def;
  const panel = jointPanel(rec).keys;
  // audiogram thresholds are printed as the chart + its compact table
  const skip = def.key === 'AUDIOGRAM' ? ['air', 'bone'] : [];
  const sectionIds = Object.keys(def.sections ?? {}).filter((sid) => !skip.includes(sid));
  const inGroup = (section: string | undefined, sid: string | null) =>
    sid ? section === sid : !section || !sectionIds.includes(section);
  return [...sectionIds.map((sid) => ({ title: def.sections![sid].fr as string | null, sid: sid as string | null })), { title: null, sid: null }]
    .map((g) => {
      const fields = def.fields.filter((f) => inGroup(f.section, g.sid) && !skip.includes(f.section ?? ''));
      const computed = (def.computed ?? []).filter((c) => inGroup(c.section, g.sid));
      // joint counts are drawn as the joint chart
      const joints = fields.filter((f) => f.type === 'joints' && rec.values[f.key]);
      const pairs = fields.filter((f) => f.type === 'bilateral' && rec.values[f.key] && (rec.values[f.key].right != null || rec.values[f.key].left != null)) as BilateralField[];
      const lines = [
        ...fields.filter((f) => f.type !== 'bilateral' && f.type !== 'joints').map((f) => ({ label: f.label.fr, value: formatValue(def, f.key, rec.values, 'fr') })),
        ...computed.filter((c) => !panel.has(c.key)).map((c) => ({ label: c.label.fr, value: formatValue(def, c.key, rec.values, 'fr') })),
      ].filter((l) => l.value);
      // the body spot, eye / ear marks: their 3D pictures under the lines
      const pictures = fields.filter((f) => (f.type === 'mapPoint' || f.type === 'marks') && rec.values[f.key] != null && chartPicture(rec, f.key));
      return { title: g.title, pairs, lines, joints, pictures };
    })
    .filter((g) => g.pairs.length || g.lines.length || g.joints.length || g.pictures.length);
}

/** A 3D chart picture of the record (saved with it), as image bytes; null when none. */
function chartPicture(rec: RecordPrintInput, key: string): Buffer | null {
  const url = rec.chartImages?.[key];
  const m = typeof url === 'string' ? /^data:image\/(?:jpeg|png);base64,(.+)$/.exec(url) : null;
  if (!m) return null;
  try {
    return Buffer.from(m[1], 'base64');
  } catch {
    return null;
  }
}

const AUDIOGRAM_CHART_H = 190;
const AUDIOGRAM_TABLE_H = 5 * 13 + 10;
const AUDIO_FREQS = [250, 500, 1000, 2000, 4000, 8000];

/**
 * Audiogram chart as printed by audiologists: frequency across, dB HL down,
 * right ear red O, left ear blue X, bone conduction < >.
 */
function drawAudiogram(doc: PDFKit.PDFDocument, values: Record<string, any>, x0: number, y0: number, w: number, fonts: { regular: string; bold: string }) {
  const h = AUDIOGRAM_CHART_H - 20;
  const pl = 30, pt = 14;
  const minDb = -10, maxDb = 120;
  const gx = x0 + pl, gw = w - pl - 8, gh = h - pt;
  const x = (i: number) => gx + 12 + (i * (gw - 24)) / (AUDIO_FREQS.length - 1);
  const y = (db: number) => y0 + pt + ((Math.max(minDb, Math.min(maxDb, db)) - minDb) * gh) / (maxDb - minDb);
  // loss bands
  const bands: Array<[number, number, string]> = [[-10, 20, '#F0FDF4'], [20, 35, '#FEFCE8'], [35, 65, '#FFF7ED'], [65, 95, '#FEF2F2'], [95, 120, '#FDF2F8']];
  for (const [a, b, c] of bands) doc.rect(gx, y(a), gw, y(b) - y(a)).fill(c);
  // grid + labels
  doc.lineWidth(0.5).strokeColor('#CBD5E1');
  doc.font(fonts.regular).fontSize(6.5).fillColor('#64748B');
  for (let db = minDb; db <= maxDb; db += 10) {
    doc.moveTo(gx, y(db)).lineTo(gx + gw, y(db)).lineWidth(db === 0 ? 1 : 0.5).stroke();
    doc.text(String(db), x0, y(db) - 3, { width: pl - 4, align: 'right' });
  }
  AUDIO_FREQS.forEach((hz, i) => {
    doc.moveTo(x(i), y0 + pt).lineTo(x(i), y0 + pt + gh).lineWidth(0.5).stroke();
    doc.text(hz >= 1000 ? `${hz / 1000}k` : String(hz), x(i) - 15, y0 + 2, { width: 30, align: 'center' });
  });
  doc.rect(gx, y0 + pt, gw, gh).lineWidth(0.8).strokeColor('#94A3B8').stroke();

  const color = { right: '#DC2626', left: '#2563EB' } as const;
  for (const side of ['right', 'left'] as const) {
    const pts = AUDIO_FREQS.flatMap((hz, i) => {
      const v = values[`air${hz}`]?.[side];
      return typeof v === 'number' ? [{ cx: x(i), cy: y(v) }] : [];
    });
    doc.lineWidth(1.4).strokeColor(color[side]);
    pts.forEach((p, i) => (i === 0 ? doc.moveTo(p.cx, p.cy) : doc.lineTo(p.cx, p.cy)));
    if (pts.length > 1) doc.stroke();
    for (const p of pts) {
      if (side === 'right') doc.circle(p.cx, p.cy, 3.6).fillAndStroke('#FFFFFF', color.right);
      else doc.moveTo(p.cx - 3.4, p.cy - 3.4).lineTo(p.cx + 3.4, p.cy + 3.4).moveTo(p.cx + 3.4, p.cy - 3.4).lineTo(p.cx - 3.4, p.cy + 3.4).lineWidth(1.4).stroke(color.left);
    }
    AUDIO_FREQS.forEach((hz, i) => {
      const v = values[`bone${hz}`]?.[side];
      if (typeof v !== 'number') return;
      const cx = x(i), cy = y(v), d = side === 'right' ? -1 : 1;
      doc.moveTo(cx + d * 5, cy - 3.6).lineTo(cx + d * 9.5, cy).lineTo(cx + d * 5, cy + 3.6).lineWidth(1.4).stroke(color[side]);
    });
  }
  // legend
  const ly = y0 + h + 6;
  doc.circle(gx + 4, ly + 3, 3).lineWidth(1.2).stroke(color.right);
  doc.font(fonts.regular).fontSize(7).fillColor('#334155').text('Oreille droite', gx + 11, ly, { lineBreak: false });
  doc.moveTo(gx + 81, ly).lineTo(gx + 87, ly + 6).moveTo(gx + 87, ly).lineTo(gx + 81, ly + 6).lineWidth(1.2).stroke(color.left);
  doc.fillColor('#334155').text('Oreille gauche', gx + 92, ly, { lineBreak: false });
  doc.text('< >  Conduction osseuse', gx + 168, ly, { lineBreak: false });
  doc.text('dB HL', x0, y0 + 2, { width: pl - 4, align: 'right' });

  // thresholds table: frequencies across, air/bone × right/left down
  const ty = y0 + AUDIOGRAM_CHART_H;
  const rowH = 13;
  const labelW = 92;
  const colW = (w - labelW) / AUDIO_FREQS.length;
  doc.rect(x0, ty, w, rowH).fill('#F1F5F9');
  doc.font(fonts.bold).fontSize(7).fillColor('#475569').text('dB HL', x0 + 4, ty + 3.5, { width: labelW - 8 });
  AUDIO_FREQS.forEach((hz, i) => doc.text(hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`, x0 + labelW + i * colW, ty + 3.5, { width: colW, align: 'center' }));
  const rows: Array<[string, 'air' | 'bone', 'right' | 'left']> = [
    ['Aérienne, OD', 'air', 'right'], ['Aérienne, OG', 'air', 'left'], ['Osseuse, OD', 'bone', 'right'], ['Osseuse, OG', 'bone', 'left'],
  ];
  rows.forEach(([label, kind, side], r) => {
    const ry = ty + rowH * (r + 1);
    doc.font(fonts.bold).fontSize(7).fillColor(color[side]).text(label, x0 + 4, ry + 3.5, { width: labelW - 8 });
    AUDIO_FREQS.forEach((hz, i) => {
      const v = values[`${kind}${hz}`]?.[side];
      doc.font(fonts.regular).fontSize(7.5).fillColor('#0F172A').text(typeof v === 'number' ? String(v) : '·', x0 + labelW + i * colW, ry + 3, { width: colW, align: 'center' });
    });
    doc.moveTo(x0, ry + rowH).lineTo(x0 + w, ry + rowH).lineWidth(0.5).strokeColor('#E2E8F0').stroke();
  });
}

/** A5 like a prescription; A4 when the record would not fit on one A5 page (audiogram…). */
function pageFor(rec: RecordPrintInput, photos: RecordPhoto[]): Page {
  const A5W = PAGE_SIZES.A5.contentW - 8;
  const body = bodyGroups(rec).reduce(
    (h, g) => h + (g.title ? 26 : 0) + (g.pairs.length ? (g.pairs.length + 1) * 15 + 6 : 0) + g.lines.length * 14 + g.joints.length * (jointChartHeight(A5W) + 10) + 6,
    0,
  );
  const chart = rec.def.key === 'AUDIOGRAM' ? AUDIOGRAM_CHART_H + AUDIOGRAM_TABLE_H + 14 : 0;
  // photos and 3D chart pictures are worth the room of an A4 page
  if (photos.length || Object.keys(rec.chartImages ?? {}).length) return PAGE_SIZES.A4;
  // header + patient bar + title ≈ 150, signature + footer ≈ 115
  return body + chart > PAGE_SIZES.A5.height - 2 * PAGE_SIZES.A5.margin - 150 - 115 ? PAGE_SIZES.A4 : PAGE_SIZES.A5;
}

export interface RecordPrintInput {
  id: string;
  patientId: string;
  doctorId: string | null;
  facilityId: string | null;
  recordedOn: string;
  createdAt: Date;
  def: RecordTypeDef;
  /** Inputs + computed values. */
  values: Record<string, any>;
  /** Medical document ids (photos…), already checked as the patient's. */
  attachments?: string[];
  /** Pictures of the 3D charts per field (data URLs), printed instead of / beside the 2D charts. */
  chartImages?: Record<string, string>;
}

/** A photo of the record, decoded for the PDF. */
interface RecordPhoto { buffer: Buffer; caption: string }
/** Photos printed per record; the rest are named under the grid. */
const MAX_PHOTOS = 9;
const MAX_PHOTO_BYTES = 12 * 1024 * 1024;
const PHOTO_COLS = 3;
const PHOTO_H = 150;
const CAPTION_H = 16;

/**
 * One specialty record as an A5 document (glasses prescription, audiogram,
 * ECG report…), with the doctor's letterhead and print settings. Right / left
 * values are printed as a table.
 */
@Injectable()
export class SpecialtyRecordPdfService {
  private readonly logger = new Logger(SpecialtyRecordPdfService.name);

  constructor(
    private readonly printConfigService: PrescriptionPrintConfigService,
    private readonly dataSource: DataSource,
    @Inject(PDF_LOGO_CACHE) private readonly logoCache: Map<string, Buffer>,
    @Optional() @Inject(forwardRef(() => MedicalDocumentService)) private readonly documents?: MedicalDocumentService,
  ) {}

  /**
   * The record's photos, as JPEG / PNG bytes (what PDFKit prints). Other files
   * (PDF traces…) and unreadable ones are left out: a missing photo must not
   * stop the record from printing.
   */
  private async loadPhotos(ids: string[]): Promise<{ photos: RecordPhoto[]; skipped: number }> {
    const photos: RecordPhoto[] = [];
    let skipped = 0;
    for (const id of ids) {
      if (photos.length >= MAX_PHOTOS || !this.documents) {
        skipped++;
        continue;
      }
      try {
        const f = await this.documents.decryptedBytes(id);
        const b = f.buffer;
        const isJpeg = b.length > 3 && b[0] === 0xff && b[1] === 0xd8;
        const isPng = b.length > 8 && b.readUInt32BE(0) === 0x89504e47;
        if ((!isJpeg && !isPng) || b.length > MAX_PHOTO_BYTES) {
          skipped++;
          continue;
        }
        photos.push({ buffer: b, caption: f.title || '' });
      } catch (e) {
        this.logger.warn(`Record photo ${id} not printed: ${(e as Error).message}`);
        skipped++;
      }
    }
    return { photos, skipped };
  }

  async generate(rec: RecordPrintInput): Promise<Buffer> {
    // entities, not raw SQL: names are encrypted columns
    const patient = await this.dataSource.getRepository(PatientEntity).findOne({ where: { id: rec.patientId } });
    if (!patient) throw new NotFoundException('Patient not found');
    const doctor = rec.doctorId
      ? await this.dataSource.getRepository(DoctorEntity).findOne({ where: { id: rec.doctorId }, relations: ['user', 'primaryBranch'] })
      : null;
    const clinic = rec.facilityId ? await this.dataSource.getRepository(ClinicEntity).findOne({ where: { id: rec.facilityId } }) : null;

    const config = await this.printConfigService.findEffectiveConfigWithOverride(rec.doctorId as any, null);
    const vis = config.fieldMap;
    const theme = buildThemeFromConfig(config);
    const fonts = resolveFontSet(config);
    const { photos, skipped } = await this.loadPhotos(rec.attachments ?? []);
    const { width: PAGE_W, height: PAGE_H, margin: MARGIN, contentW: CONTENT_W } = pageFor(rec, photos);
    const layout: LayoutCtx = { margin: MARGIN, contentW: CONTENT_W, fonts };

    const branch: any = doctor?.primaryBranch;
    const logoUrl = config.logoUrl || branch?.logoImageUrl || clinic?.logoImageUrl;
    const logo = config.showLogo !== false && logoUrl ? await resolveLogoBuffer(logoUrl, this.logoCache, this.logger) : null;
    const letterhead = config.letterheadImageUrl ? await resolveLogoBuffer(config.letterheadImageUrl, this.logoCache, this.logger) : null;
    const phone = branch?.phoneNumber || (await facilityMainPhone(this.dataSource, clinic?.id).catch(() => null)) || '';

    const doctorName = doctor?.user ? `Dr. ${san(doctor.user.firstName)} ${san(doctor.user.lastName)}` : 'Médecin';
    const title = rec.def.label.fr;

    return new Promise(async (resolve, reject) => {
      try {
        const doc = embedFonts(
          new PDFDocument({
            size: [PAGE_W, PAGE_H],
            margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
            bufferPages: true,
            info: { Title: title, Author: doctorName },
          }),
        );
        const chunks: Buffer[] = [];
        doc.on('data', (c) => chunks.push(c));
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);

        if (letterhead) drawLetterhead(doc, letterhead, PAGE_W, PAGE_H, this.logger);
        if (vis.header) {
          const header: HeaderContext = {
            clinicName: san(branch?.name || clinic?.name || 'CABINET MÉDICAL'),
            contactLine: [san(branch?.address || (clinic as any)?.address || ''), phone ? `Tél : ${san(phone)}` : ''].filter(Boolean).join('  ·  '),
            doctorLine: `${doctorName}  ·  ${san(specialtyPractitioner(doctor?.specialization) || 'Médecin')}`,
            ordreNumber: doctor?.ordreNumber ?? null,
          };
          await drawHeader(doc, layout, theme, header, logo, config, this.logger);
        }
        if (vis.patientBar) {
          const age = patient.dateOfBirth ? calcAge(new Date(patient.dateOfBirth)) : null;
          drawPatientBar(doc, layout, theme, {
            patientName: san(`${patient.firstName || ''} ${patient.lastName || ''}`.trim() || 'Patient(e)'),
            rightInfo: age !== null ? `Âge : ${age} ans` : undefined,
            barHeight: 24,
          });
        }

        // title
        const titleY = doc.y;
        doc.roundedRect(MARGIN, titleY, CONTENT_W, 24, 6).fillAndStroke(theme.accentLight, theme.accentMid);
        doc.fillColor(theme.accent).fontSize(10.5).font(fonts.bold)
          .text(sanClinical(title.toUpperCase()), MARGIN, titleY + 7, { align: 'center', width: CONTENT_W });
        doc.y = titleY + 24 + 12;

        this.drawBody(doc, rec, fonts, theme, layout, PAGE_H);
        if (photos.length || skipped) this.drawPhotos(doc, photos, skipped, fonts, theme, layout, PAGE_H);

        // signature
        const footerSpace = (vis.signature ? 80 : 0) + (vis.footer ? 35 : 0);
        const minY = PAGE_H - MARGIN - footerSpace;
        if (doc.y > minY) {
          doc.addPage();
          doc.y = MARGIN + 10;
        } else doc.y = Math.max(doc.y, minY);
        if (vis.signature) {
          const commune = branch?.commune || '';
          const day = format(new Date(`${rec.recordedOn}T12:00:00`), 'dd MMMM yyyy', { locale: fr });
          doc.fillColor(DEFAULT_PALETTE.textDark).fontSize(8.5).font(fonts.regular)
            .text(`Fait ${hasValue(commune) ? `à ${san(commune)}, ` : ''}le ${day}`, MARGIN, doc.y);
          doc.y += 14;
          drawStampBlock(doc, layout, theme, {
            signature: null,
            stampBoxY: doc.y,
            twoBoxes: false,
            boxH: 55,
            primaryLabel: 'Cachet et signature du médecin',
            primaryBottomText: doctorName,
          });
        }
        if (vis.footer) {
          const footerTop = PAGE_H - 28 - 30;
          if (doc.y < footerTop) doc.y = footerTop;
          drawFooter(doc, layout, {
            refText: `SPR-${rec.id.slice(0, 8).toUpperCase()}`,
            customText: hasValue(config.footerText) ? san(config.footerText!) : undefined,
          });
        }
        doc.end();
      } catch (e) {
        this.logger.error(`Specialty record PDF failed: ${(e as Error).message}`);
        reject(e);
      }
    });
  }

  /** Sections in order: right/left values as a table, the others as "label : value". */
  private drawBody(doc: PDFKit.PDFDocument, rec: RecordPrintInput, fonts: { regular: string; bold: string }, theme: any, layout: LayoutCtx, PAGE_H: number) {
    const { margin: MARGIN, contentW: CONTENT_W } = layout;
    const x = MARGIN + 4;
    const w = CONTENT_W - 8;
    const bottom = PAGE_H - MARGIN - 40;
    const ensure = (h: number) => {
      if (doc.y + h > bottom) {
        doc.addPage();
        doc.y = MARGIN + 10;
      }
    };
    if (rec.def.key === 'AUDIOGRAM') {
      ensure(AUDIOGRAM_CHART_H + AUDIOGRAM_TABLE_H);
      const top = doc.y; // pdfkit text() moves doc.y: place the next block from the top
      drawAudiogram(doc, rec.values, x, top, w, fonts);
      doc.y = top + AUDIOGRAM_CHART_H + AUDIOGRAM_TABLE_H + 4;
    }

    for (const { title, pairs, lines, joints, pictures } of bodyGroups(rec)) {
      ensure(40 + (joints.length ? jointChartHeight(w) : 0));
      if (title) {
        // not upper-cased: units such as dB must keep their case
        drawSectionTitle(doc, { margin: MARGIN, contentW: CONTENT_W, fonts } as LayoutCtx, theme, sanClinical(title));
        doc.y += 6;
      }

      for (const f of joints) {
        ensure(jointChartHeight(w) + 8);
        const top = doc.y;
        const h = drawJointChart(doc, rec.values[f.key], x, top, w, fonts, jointPanel(rec).scores, chartPicture(rec, f.key));
        doc.x = MARGIN;
        doc.y = top + h + 10;
      }

      if (pairs.length) {
        const sides = pairs[0].sides ?? { right: { fr: 'Droit' }, left: { fr: 'Gauche' } };
        const labelW = w * 0.4;
        const colW = (w - labelW) / 2;
        const rowH = 15;
        ensure(rowH * 2);
        let y = doc.y;
        doc.rect(x, y, w, rowH).fill(theme.accentLight);
        doc.fillColor(theme.accent).font(fonts.bold).fontSize(8)
          .text(sanClinical(sides.right.fr), x + labelW, y + 4, { width: colW, align: 'center' })
          .text(sanClinical(sides.left.fr), x + labelW + colW, y + 4, { width: colW, align: 'center' });
        y += rowH;
        for (const f of pairs) {
          if (y + rowH > bottom) {
            doc.addPage();
            y = MARGIN + 10;
          }
          const v = rec.values[f.key];
          doc.fillColor('#475569').font(fonts.bold).fontSize(8).text(sanClinical(f.label.fr), x + 4, y + 4, { width: labelW - 8 });
          doc.fillColor('#0F172A').font(fonts.regular).fontSize(9)
            .text(sanClinical(formatScalar(f.of, v.right, 'fr')) || '—', x + labelW, y + 3.5, { width: colW, align: 'center' })
            .text(sanClinical(formatScalar(f.of, v.left, 'fr')) || '—', x + labelW + colW, y + 3.5, { width: colW, align: 'center' });
          doc.moveTo(x, y + rowH).lineTo(x + w, y + rowH).strokeColor('#E2E8F0').lineWidth(0.5).stroke();
          y += rowH;
        }
        doc.y = y + 6;
      }

      for (const l of lines) {
        ensure(14);
        doc.font(fonts.bold).fontSize(8.5).fillColor('#475569')
          .text(`${sanClinical(l.label)} : `, x, doc.y, { width: w, continued: true })
          .font(fonts.regular).fillColor('#0F172A').text(sanClinical(l.value));
        doc.y += 2;
      }

      for (const f of pictures) {
        const buf = chartPicture(rec, f.key)!;
        let img: any;
        try {
          img = (doc as any).openImage(buf);
        } catch {
          continue; // not a picture PDFKit can read: the line above already says it
        }
        const maxH = f.type === 'mapPoint' ? 300 : 210;
        const scale = Math.min(w / img.width, maxH / img.height);
        const iw = img.width * scale;
        const ih = img.height * scale;
        ensure(ih + 10);
        const top = doc.y + 4;
        const left = x + (w - iw) / 2;
        doc.save();
        doc.roundedRect(left, top, iw, ih, 8).clip();
        doc.image(img, left, top, { width: iw, height: ih });
        doc.restore();
        doc.roundedRect(left, top, iw, ih, 8).lineWidth(0.6).stroke('#E2E8F0');
        doc.x = MARGIN;
        doc.y = top + ih + 8;
      }
      doc.y += 6;
    }
  }

  /** The record's photos as a grid of framed thumbnails with their names. */
  private drawPhotos(doc: PDFKit.PDFDocument, photos: RecordPhoto[], skipped: number, fonts: { regular: string; bold: string }, theme: any, layout: LayoutCtx, PAGE_H: number) {
    const { margin: MARGIN, contentW: CONTENT_W } = layout;
    const x0 = MARGIN + 4;
    const w = CONTENT_W - 8;
    const gap = 10;
    const cellW = (w - gap * (PHOTO_COLS - 1)) / PHOTO_COLS;
    const bottom = PAGE_H - MARGIN - 40;
    if (doc.y + 30 + PHOTO_H + CAPTION_H > bottom) {
      doc.addPage();
      doc.y = MARGIN + 10;
    }
    drawSectionTitle(doc, layout, theme, photos.length ? `Photos (${photos.length})` : 'Pièces jointes');
    doc.y += 8;
    let y = doc.y;
    photos.forEach((p, i) => {
      const col = i % PHOTO_COLS;
      if (col === 0 && i > 0) y += PHOTO_H + CAPTION_H + gap;
      if (col === 0 && y + PHOTO_H + CAPTION_H > bottom) {
        doc.addPage();
        y = MARGIN + 10;
      }
      const x = x0 + col * (cellW + gap);
      doc.roundedRect(x, y, cellW, PHOTO_H, 6).fill('#F1F5F9');
      try {
        doc.save();
        doc.roundedRect(x, y, cellW, PHOTO_H, 6).clip();
        doc.image(p.buffer, x, y, { cover: [cellW, PHOTO_H], align: 'center', valign: 'center' });
        doc.restore();
      } catch (e) {
        doc.restore();
        doc.font(fonts.regular).fontSize(7.5).fillColor('#94A3B8').text('Image illisible', x, y + PHOTO_H / 2 - 4, { width: cellW, align: 'center' });
      }
      doc.roundedRect(x, y, cellW, PHOTO_H, 6).lineWidth(0.6).stroke('#CBD5E1');
      const caption = sanClinical(p.caption || `Photo ${i + 1}`);
      doc.font(fonts.regular).fontSize(7.5).fillColor('#475569')
        .text(caption, x, y + PHOTO_H + 4, { width: cellW, align: 'center', height: CAPTION_H - 4, ellipsis: true, lineBreak: false });
    });
    y += photos.length ? PHOTO_H + CAPTION_H + 6 : 0;
    if (skipped) {
      doc.font(fonts.regular).fontSize(7.5).fillColor('#64748B')
        .text(skipped === 1 ? 'Une autre pièce jointe (document, tracé…) est consultable dans le dossier Shiffa.' : `${skipped} autres pièces jointes (documents, tracés…) sont consultables dans le dossier Shiffa.`, x0, y, { width: w });
      y += 14;
    }
    doc.x = MARGIN;
    doc.y = y + 4;
  }
}
