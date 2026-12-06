import { BODY_JOINTS, BODY_OUTLINE, HANDS, type HandSide } from './joint-chart.geometry';
import { jointName } from './record-types/engine';

/** The joint chart drawing is a square: body in the middle, hands enlarged on both sides. */
const VIEW = 440;
const TENDER = '#DC2626';
const SWOLLEN = '#2563EB';
const SKIN_TOP = '#FBF4EE';
const SKIN_BOTTOM = '#F3E7DD';
const SKIN_EDGE = '#A88D79';
const HAND_PLACES: Array<{ side: HandSide; x: number; suffix: string; label: string }> = [
  { side: 'right', x: 0, suffix: '_R', label: 'Main droite' },
  { side: 'left', x: 314, suffix: '_L', label: 'Main gauche' },
];

const LEVEL_TONES: Record<string, { bg: string; fg: string }> = {
  REMISSION: { bg: '#F0FDF4', fg: '#15803D' },
  LOW: { bg: '#F7FEE7', fg: '#4D7C0F' },
  MODERATE: { bg: '#FFF7ED', fg: '#C2410C' },
  HIGH: { bg: '#FEF2F2', fg: '#B91C1C' },
  NONE: { bg: '#F8FAFC', fg: '#475569' },
};

export interface JointsValue { tender: string[]; swollen: string[] }

/** Height of the block drawn by drawJointChart for a content width. */
export function jointChartHeight(w: number) {
  return Math.min(250, Math.max(190, w * 0.55));
}

function jointDot(doc: PDFKit.PDFDocument, x: number, y: number, r: number, tender: boolean, swollen: boolean) {
  doc.circle(x, y, r)
    .lineWidth(swollen ? r * 0.32 : 1)
    .fillOpacity(tender ? 0.92 : 0.88)
    .fillAndStroke(tender ? TENDER : '#FFFFFF', swollen ? SWOLLEN : tender ? '#B91C1C' : '#94A3B8');
  doc.fillOpacity(1);
}

function hand(doc: PDFKit.PDFDocument, side: HandSide, v: JointsValue, suffix: string) {
  const g = HANDS[side];
  // outline: palm + fingers drawn thick in the edge colour, then the skin on top
  doc.path(g.palm).lineWidth(1.8).lineJoin('round').fillAndStroke(SKIN_EDGE, SKIN_EDGE);
  doc.lineCap('round');
  for (const c of g.caps) doc.moveTo(c.x1, c.y1).lineTo(c.x2, c.y2).lineWidth(c.w + 1.8).stroke(SKIN_EDGE);
  const skin = doc.linearGradient(0, 0, 0, 150);
  skin.stop(0, SKIN_TOP).stop(1, '#F1E3D8');
  doc.path(g.palm).fill(skin);
  for (const c of g.caps) doc.moveTo(c.x1, c.y1).lineTo(c.x2, c.y2).lineWidth(c.w).stroke('#F6ECE3');
  // finger creases and nails
  for (const c of g.caps.slice(0, 4)) {
    const at = (t: number) => [c.x1 + (c.x2 - c.x1) * t, c.y1 + (c.y2 - c.y1) * t] as const;
    const nx = -(c.y2 - c.y1), ny = c.x2 - c.x1, L = Math.hypot(nx, ny), ux = nx / L, uy = ny / L;
    for (const [t, k] of [[0.56, 0.28], [0.6, 0.22], [0.79, 0.24]] as const) {
      const [x, y] = at(t);
      const h = c.w * k;
      doc.moveTo(x - ux * h, y - uy * h).quadraticCurveTo(x, y + 1.4, x + ux * h, y + uy * h).lineWidth(0.6).stroke('#C9AE9A');
    }
    const [ex, ey] = at(0.91);
    doc.ellipse(ex, ey, c.w * 0.27, c.w * 0.36).lineWidth(0.5).fillAndStroke('#EFDCD0', '#D2B8A6');
  }
  const t = g.caps[5];
  doc.ellipse(t.x2 + (t.x1 - t.x2) * 0.2, t.y2 + (t.y1 - t.y2) * 0.2, 3.6, 4.4).lineWidth(0.5).fillAndStroke('#EFDCD0', '#D2B8A6');
  // the wrist fades out
  const fade = doc.linearGradient(0, 128, 0, 152);
  fade.stop(0, '#FFFFFF', 0).stop(1, '#FFFFFF', 1);
  doc.rect(0, 128, 120, 24).fill(fade);
  for (const j of g.joints) jointDot(doc, j.x, j.y, 5, v.tender.includes(`${j.id}${suffix}`), v.swollen.includes(`${j.id}${suffix}`));
}

/**
 * DAS28 joint chart as on screen (body + both hands, tender joints red, swollen
 * joints ringed blue), with the counts and the joints named beside it.
 */
export function drawJointChart(
  doc: PDFKit.PDFDocument,
  raw: any,
  x0: number,
  y0: number,
  w: number,
  fonts: { regular: string; bold: string },
  scores: Array<{ label: string; value: string; level?: string | null; levelText?: string | null }>,
  /** Picture of the 3D joint chart (body + both hands), drawn instead of the 2D one. */
  picture?: Buffer | null,
) {
  const v: JointsValue = {
    tender: Array.isArray(raw?.tender) ? raw.tender : [],
    swollen: Array.isArray(raw?.swollen) ? raw.swollen : [],
  };
  const H = jointChartHeight(w);
  const s = H / VIEW;

  // frame
  // white: the hands' wrists fade into it
  doc.roundedRect(x0, y0, H, H, 8).lineWidth(0.6).fillAndStroke('#FFFFFF', '#E2E8F0');

  if (picture) {
    doc.save();
    doc.roundedRect(x0, y0, H, H, 8).clip();
    doc.image(picture, x0 + 1, y0 + 1, { fit: [H - 2, H - 2], align: 'center', valign: 'center' });
    doc.restore();
    doc.roundedRect(x0, y0, H, H, 8).lineWidth(0.6).stroke('#E2E8F0');
  } else {
    doc.save();
    doc.translate(x0, y0).scale(s);
    // body
    doc.save();
    doc.translate(120, 0);
    const skin = doc.linearGradient(0, 0, 0, 440);
    skin.stop(0, SKIN_TOP).stop(1, SKIN_BOTTOM);
    doc.path(BODY_OUTLINE).fill(skin);
    doc.save();
    doc.path(BODY_OUTLINE).clip();
    doc.path(BODY_OUTLINE).lineWidth(7).strokeOpacity(0.35).stroke('#C9AE9A');
    doc.restore();
    doc.strokeOpacity(1);
    doc.path(BODY_OUTLINE).lineWidth(0.9).stroke(SKIN_EDGE);
    doc.font(fonts.bold).fontSize(11).fillColor('#94A3B8');
    doc.text('D', 4, 8, { lineBreak: false });
    doc.text('G', 186, 8, { lineBreak: false });
    for (const j of BODY_JOINTS) jointDot(doc, j.x, j.y, 7, v.tender.includes(j.id), v.swollen.includes(j.id));
    doc.restore();
    // hands
    for (const h of HAND_PLACES) {
      doc.save();
      doc.translate(h.x, 140).scale(1.05);
      hand(doc, h.side, v, h.suffix);
      doc.restore();
      doc.font(fonts.regular).fontSize(12).fillColor('#64748B').text(h.label, h.x, 300, { width: 126, align: 'center', lineBreak: false });
    }
    doc.restore();
  }

  // beside the chart: counts, joints named, scores
  const px = x0 + H + 14;
  const pw = x0 + w - px;
  let y = y0 + 2;
  const count = (color: string, ring: boolean, label: string, n: number, ids: string[]) => {
    doc.circle(px + 5, y + 6, 4.2).lineWidth(ring ? 1.6 : 0.8).fillAndStroke(ring ? '#FFFFFF' : color, color);
    doc.font(fonts.bold).fontSize(9).fillColor('#0F172A').text(label, px + 15, y + 1.5, { width: pw - 60, lineBreak: false });
    doc.font(fonts.bold).fontSize(13).fillColor(color).text(`${n}`, px + pw - 44, y - 1, { width: 30, align: 'right', lineBreak: false });
    doc.font(fonts.regular).fontSize(8).fillColor('#94A3B8').text('/28', px + pw - 14, y + 3, { width: 14, lineBreak: false });
    y += 17;
    const names = ids.map((id) => jointName(id, 'fr')).join(', ');
    doc.font(fonts.regular).fontSize(7.5).fillColor('#475569');
    const text = names || 'Aucune';
    doc.text(text, px + 15, y, { width: pw - 15 });
    y += doc.heightOfString(text, { width: pw - 15 }) + 9;
  };
  count(TENDER, false, 'Douloureuses', v.tender.length, v.tender);
  count(SWOLLEN, true, 'Gonflées', v.swollen.length, v.swollen);

  // disease activity scores: value + activity chip
  if (scores.length) {
    y += 2;
    doc.moveTo(px, y).lineTo(px + pw, y).lineWidth(0.5).stroke('#E2E8F0');
    y += 10;
    doc.font(fonts.bold).fontSize(7.5).fillColor('#64748B').text('ACTIVITÉ DE LA MALADIE', px, y, { width: pw, characterSpacing: 0.4, lineBreak: false });
    y += 15;
    for (const sc of scores) {
      if (y > y0 + H - 22) break;
      const tone = LEVEL_TONES[sc.level ?? ''] ?? LEVEL_TONES.NONE;
      doc.roundedRect(px, y, pw, 22, 5).fill(tone.bg);
      doc.font(fonts.regular).fontSize(8).fillColor('#475569').text(sc.label, px + 8, y + 7, { width: pw * 0.42, lineBreak: false });
      doc.font(fonts.bold).fontSize(10.5).fillColor('#0F172A').text(sc.value, px + pw * 0.38, y + 5.5, { width: pw * 0.2, align: 'right', lineBreak: false });
      if (sc.levelText) doc.font(fonts.bold).fontSize(7.5).fillColor(tone.fg).text(sc.levelText, px + pw * 0.6, y + 7.5, { width: pw * 0.4 - 8, align: 'right', lineBreak: false });
      y += 26;
    }
  }
  return H;
}
