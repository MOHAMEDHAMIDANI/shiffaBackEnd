import { Logger } from '@nestjs/common';
import * as fs from 'fs';
import { format } from 'date-fns';
import { ResolvedPrintConfig } from 'src/prescription_print_config/prescription_print_config.service';

// ─────────────────────────────────────────────────────────────────────────────
//  PAGE SIZE PRESETS
// ─────────────────────────────────────────────────────────────────────────────

export interface PagePreset {
  width: number;
  height: number;
  margin: number;
  contentW: number;
  marginX?: number; // alias used by A4 (left/right margin differs from top/bottom)
}

export const PAGE_SIZES: Record<'A5' | 'A4', PagePreset> = {
  A5: {
    width: 419.53,
    height: 595.28,
    margin: 32,
    contentW: 419.53 - 32 * 2, // 355.53 pt
  },
  A4: {
    width: 595.28,
    height: 841.89,
    margin: 28,
    marginX: 40,
    contentW: 595.28 - 40 * 2, // 515.28 pt
  },
};

// ─────────────────────────────────────────────────────────────────────────────
//  DEFAULT COLOUR PALETTE
// ─────────────────────────────────────────────────────────────────────────────

export interface PdfPalette {
  accent: string;
  accentLight: string;
  accentMid: string;
  textDark: string;
  textMuted: string;
  textLight: string;
  divider: string;
  stampBorder: string;
}

/** Default green-teal clinical palette */
export const DEFAULT_PALETTE: PdfPalette = {
  accent: '#0A6B52',
  accentLight: '#E6F4F0',
  accentMid: '#9FD9C9',
  textDark: '#0F1923',
  textMuted: '#6B7280',
  textLight: '#9CA3AF',
  divider: '#E5E7EB',
  stampBorder: '#CBD5E1',
};

// ─────────────────────────────────────────────────────────────────────────────
/**
 * Blends a 6-digit hex color with white (255, 255, 255).
 * Factor 0 = original color, factor 1 = pure white.
 * Always returns a clean 6-digit hex string compatible with PDFKit.
 */
export function blendWithWhite(hex: string, factor: number): string {
  if (!hex || typeof hex !== 'string') return '#FFFFFF';
  const clean = hex.replace(/[^0-9A-Fa-f]/g, '').slice(0, 6);
  if (clean.length !== 6) return '#FFFFFF';

  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);

  const t = Math.max(0, Math.min(1, factor));
  const newR = Math.round(r + (255 - r) * t);
  const newG = Math.round(g + (255 - g) * t);
  const newB = Math.round(b + (255 - b) * t);

  return `#${newR.toString(16).padStart(2, '0').toUpperCase()}${newG
    .toString(16)
    .padStart(2, '0')
    .toUpperCase()}${newB.toString(16).padStart(2, '0').toUpperCase()}`;
}

export function buildThemeFromConfig(config: ResolvedPrintConfig): PdfPalette {
  const accent =
    config.primaryColor &&
    config.primaryColor.startsWith('#') &&
    config.primaryColor.length === 7
      ? config.primaryColor
      : DEFAULT_PALETTE.accent;

  // Use secondaryColor as source for light/mid tints if provided, otherwise derive from accent
  const tintSource =
    config.secondaryColor &&
    config.secondaryColor.startsWith('#') &&
    config.secondaryColor.length === 7
      ? config.secondaryColor
      : accent;

  // factor 0.91 gives an ultra-soft, legible, elegant pastel band (e.g. #E6F4F0)
  // NEVER use 8-digit hex (#RRGGBBAA) because PDFKit does not support alpha in hex!
  const accentLight = blendWithWhite(tintSource, 0.91);
  const accentMid = blendWithWhite(tintSource, 0.70);

  return {
    accent,
    accentLight,
    accentMid,
    textDark: DEFAULT_PALETTE.textDark,
    textMuted: DEFAULT_PALETTE.textMuted,
    textLight: DEFAULT_PALETTE.textLight,
    divider: DEFAULT_PALETTE.divider,
    stampBorder: DEFAULT_PALETTE.stampBorder,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
//  LOGO RESOLVER  (cache-first, local-file → HTTP fallback)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resolves a logo URL to a Buffer.
 * - Cache hit (by URL) → instant return.
 * - Local file path → reads from disk.
 * - HTTP/HTTPS URL → fetches with 5 s timeout.
 * - Any failure → returns null; PDF renders without a logo.
 *
 * @param url   Logo URL or local path.
 * @param cache Shared in-memory cache (keyed by URL).
 * @param logger NestJS Logger instance of the calling service.
 */
export async function resolveLogoBuffer(
  url: string,
  cache: Map<string, Buffer>,
  logger: Logger,
): Promise<Buffer | null> {
  if (!url) return null;
  if (cache.has(url)) {
    const cached = cache.get(url)!;
    return cached.length > 0 ? cached : null;
  }

  try {
    // Local filesystem path (dev / seeded fixtures)
    if (fs.existsSync(url)) {
      const buf = await fs.promises.readFile(url);
      cache.set(url, buf);
      return buf;
    }

    let fetchUrl = url;
    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      const base =
        process.env.STORAGE_PUBLIC_BASE_URL ||
        process.env.STORAGE_ENDPOINT ||
        'http://localhost:9000';
      fetchUrl = `${base.replace(/\/$/, '')}/${url.replace(/^\//, '')}`;
    }

    logger.log(`[Logo] Cache miss — fetching: ${fetchUrl}`);
    const resp = await fetch(fetchUrl, { signal: AbortSignal.timeout(5000) });
    if (!resp.ok) {
      logger.warn(`[Logo] Fetch returned ${resp.status} for ${fetchUrl}`);
      cache.set(url, Buffer.alloc(0));
      return null;
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    cache.set(url, buf);
    logger.log(`[Logo] Cached (${Math.round(buf.length / 1024)} KB) for ${url}`);
    return buf;
  } catch (err) {
    logger.warn(`[Logo] Fetch failed for ${url}: ${(err as Error).message}`);
    cache.set(url, Buffer.alloc(0));
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  UTILITY HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/** Strips non-Latin / non-extended-Latin characters for PDFKit built-in fonts. */
export function san(text: string | null | undefined): string {
  if (!text) return '';
  return String(text)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u00B7\u2022]/g, '-') // Replace middle dot and bullet so they never become '?'
    .replace(/[^\x00-\x7F\u00A0-\u024F]/g, '');
}

/**
 * san() for clinical text: symbols the PDF fonts may lack are written out
 * first (CHA₂DS₂-VASc → CHA2DS2-VASc, ≥ → >=), so san() does not drop them.
 */
export function sanClinical(text: string | null | undefined): string {
  if (!text) return '';
  return san(
    String(text)
      .replace(/[₀-₉]/g, (c) => String(c.charCodeAt(0) - 0x2080))
      .replace(/≥/g, '>=')
      .replace(/≤/g, '<=')
      .replace(/→/g, '->')
      .replace(/−/g, '-')
      .replace(/…/g, '...'),
  );
}

/** Returns true only for non-empty, non-whitespace strings. */
export const hasValue = (v: string | null | undefined): v is string =>
  typeof v === 'string' && v.trim().length > 0;

/** Measures wrapped text height without advancing the cursor. */
export function textH(
  doc: PDFKit.PDFDocument,
  text: string,
  width: number,
  fontSize: number,
  fontName = 'Helvetica',
): number {
  doc.font(fontName).fontSize(fontSize);
  return doc.heightOfString(text, { width });
}

/** Calculates age in years from a date of birth. */
export function calcAge(dob: Date): number {
  const now = new Date();
  let years = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) years--;
  return years;
}

/** Formats a date as dd/MM/yyyy, returns '—' on failure. */
export function fmtDateShort(d: Date | string | null | undefined): string {
  if (!d) return '—';
  try {
    return format(new Date(d as string), 'dd/MM/yyyy');
  } catch {
    return '—';
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  FONT RESOLVER
//  Maps the user-configurable fontFamily string to PDFKit font names.
// ─────────────────────────────────────────────────────────────────────────────

export type AllowedFont = 'Helvetica' | 'Times-Roman' | 'Courier';

export interface FontSet {
  regular: string;
  bold: string;
  italic: string;
  boldItalic: string;
}

const FONT_SETS: Record<AllowedFont, FontSet> = {
  Helvetica: {
    regular: 'Helvetica',
    bold: 'Helvetica-Bold',
    italic: 'Helvetica-Oblique',
    boldItalic: 'Helvetica-BoldOblique',
  },
  'Times-Roman': {
    regular: 'Times-Roman',
    bold: 'Times-Bold',
    italic: 'Times-Italic',
    boldItalic: 'Times-BoldItalic',
  },
  Courier: {
    regular: 'Courier',
    bold: 'Courier-Bold',
    italic: 'Courier-Oblique',
    boldItalic: 'Courier-BoldOblique',
  },
};

export function resolveFontSet(config: ResolvedPrintConfig): FontSet {
  const family = (config.fontFamily as AllowedFont) || 'Helvetica';
  return FONT_SETS[family] ?? FONT_SETS['Helvetica'];
}

// ─────────────────────────────────────────────────────────────────────────────
//  DRAWING: LETTERHEAD BACKGROUND
//  Full-page image at 0.15 opacity — drawn FIRST, before all content.
// ─────────────────────────────────────────────────────────────────────────────

export function drawLetterhead(
  doc: PDFKit.PDFDocument,
  imageBuffer: Buffer,
  pageWidth: number,
  pageHeight: number,
  logger: Logger,
  dimToWatermark = false,
): void {
  try {
    let imgWidth: number | undefined;
    let imgHeight: number | undefined;
    try {
      const img = (doc as any).openImage(imageBuffer);
      if (img && img.width && img.height) {
        imgWidth = img.width;
        imgHeight = img.height;
      }
    } catch {
      // fallback if openImage cannot parse
    }

    if (imgWidth && imgHeight) {
      const imgRatio = imgWidth / imgHeight;
      const pageRatio = pageWidth / pageHeight;
      // If the template aspect ratio is roughly portrait/page-shaped (within 25% of A5/A4 aspect ratio ~ 0.707),
      // scale it to fill the entire page [pageWidth, pageHeight] so no text or clinic header is cropped.
      if (Math.abs(imgRatio - pageRatio) / pageRatio < 0.25) {
        doc.image(imageBuffer, 0, 0, {
          width: pageWidth,
          height: pageHeight,
        });
      } else {
        // For non-standard dimensions, fit centered to avoid distortion or clipping
        doc.image(imageBuffer, 0, 0, {
          fit: [pageWidth, pageHeight],
          align: 'center',
          valign: 'center',
        });
      }
    } else {
      doc.image(imageBuffer, 0, 0, {
        width: pageWidth,
        height: pageHeight,
      });
    }

    if (dimToWatermark) {
      // Optional veil only when expressly asked for a faded watermark
      doc
        .rect(0, 0, pageWidth, pageHeight)
        .fillOpacity(0.85)
        .fill('#FFFFFF')
        .fillOpacity(1);
    }
  } catch (err) {
    // Graceful degradation: if the image is invalid, skip it silently.
    logger.warn(
      `[Letterhead] Failed to draw background image: ${(err as Error).message}`,
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  DRAWING: HEADER
//  Clinic name → contact line → doctor name/specialty → ordre pill → divider.
//  Logo drawn top-right if provided.
// ─────────────────────────────────────────────────────────────────────────────

export interface HeaderContext {
  clinicName: string;
  contactLine: string; // already formatted "address · Tél: xxx"
  doctorLine: string;  // e.g. "Dr. Ahmed Meziane · Cardiologie"
  ordreNumber?: string | null;
}

export interface LayoutCtx {
  margin: number;
  contentW: number;
  fonts: FontSet;
}

export async function drawHeader(
  doc: PDFKit.PDFDocument,
  layout: LayoutCtx,
  theme: PdfPalette,
  headerCtx: HeaderContext,
  logoBuffer: Buffer | null,
  config: ResolvedPrintConfig,
  logger: Logger,
): Promise<void> {
  const { margin, contentW, fonts } = layout;
  const logoW = 58;
  const logoH = 42;
  const startY = doc.y;

  const showLogo = config.showLogo !== false && !!logoBuffer;
  const headerLayout = (config.headerLayout as string) || 'logo-right';

  if (showLogo && headerLayout === 'logo-center') {
    // ── CENTERED LOGO LAYOUT ────────────────────────────────────────────────
    const logoX = margin + (contentW - logoW) / 2;
    const logoY = startY;

    try {
      doc.image(logoBuffer!, logoX, logoY, {
        width: logoW,
        height: logoH,
        fit: [logoW, logoH],
        align: 'center',
        valign: 'center',
      });
    } catch (e) {
      logger.warn(`[Header] Failed to draw logo: ${(e as Error).message}`);
    }

    const textStartY = startY + logoH + 6;
    doc.y = textStartY;

    // Clinic name
    doc
      .fillColor(DEFAULT_PALETTE.textDark)
      .fontSize(12)
      .font(fonts.bold)
      .text(san(headerCtx.clinicName || 'CABINET MÉDICAL'), margin, textStartY, {
        width: contentW,
        align: 'center',
      });

    // Contact line
    if (headerCtx.contactLine) {
      doc
        .fillColor(DEFAULT_PALETTE.textMuted)
        .fontSize(7.5)
        .font(fonts.regular)
        .text(headerCtx.contactLine, margin, doc.y + 1, {
          width: contentW,
          align: 'center',
        });
    }

    // Doctor name + specialty
    doc
      .fillColor(DEFAULT_PALETTE.textDark)
      .fontSize(11)
      .font(fonts.bold)
      .text(san(headerCtx.doctorLine), margin, doc.y + 2, {
        width: contentW,
        align: 'center',
      });

    // Ordre No. pill (centered)
    if (hasValue(headerCtx.ordreNumber)) {
      const pillTxt = `N° Ordre : ${san(headerCtx.ordreNumber)}`;
      doc.fontSize(7.5).font(fonts.regular);
      const pillW = doc.widthOfString(pillTxt) + 14;
      const pillH = 13;
      const pillX = margin + (contentW - pillW) / 2;
      const pillY = doc.y + 3;
      doc
        .roundedRect(pillX, pillY, pillW, pillH, 6)
        .fillAndStroke(theme.accentLight, theme.accentMid);
      doc
        .fillColor(theme.accent)
        .fontSize(7.5)
        .font(fonts.regular)
        .text(pillTxt, pillX, pillY + 2.5, {
          width: pillW,
          align: 'center',
        });
      doc.y = pillY + pillH;
    }

    doc.y += 8;
  } else {
    // ── SIDE-BY-SIDE OR NO-LOGO LAYOUT ──────────────────────────────────────
    const isLogoLeft = showLogo && headerLayout === 'logo-left';
    const isLogoRight = showLogo && headerLayout === 'logo-right';

    const textX = isLogoLeft ? margin + logoW + 14 : margin;
    const textW = isLogoLeft || isLogoRight
      ? contentW - logoW - 14
      : contentW;

    const logoX = isLogoLeft ? margin : margin + contentW - logoW;
    const logoY = startY + 2;

    // Clinic name
    doc
      .fillColor(DEFAULT_PALETTE.textDark)
      .fontSize(12)
      .font(fonts.bold)
      .text(san(headerCtx.clinicName || 'CABINET MÉDICAL'), textX, startY, {
        width: textW,
      });

    // Contact line
    if (headerCtx.contactLine) {
      doc
        .fillColor(DEFAULT_PALETTE.textMuted)
        .fontSize(7.5)
        .font(fonts.regular)
        .text(headerCtx.contactLine, textX, doc.y + 1, { width: textW });
    }

    // Doctor name + specialty
    doc
      .fillColor(DEFAULT_PALETTE.textDark)
      .fontSize(11)
      .font(fonts.bold)
      .text(san(headerCtx.doctorLine), textX, doc.y + 2, { width: textW });

    // Ordre No. pill
    if (hasValue(headerCtx.ordreNumber)) {
      const pillTxt = `N° Ordre : ${san(headerCtx.ordreNumber)}`;
      doc.fontSize(7.5).font(fonts.regular);
      const pillW = doc.widthOfString(pillTxt) + 14;
      const pillH = 13;
      const pillY = doc.y + 3;
      doc
        .roundedRect(textX, pillY, pillW, pillH, 6)
        .fillAndStroke(theme.accentLight, theme.accentMid);
      doc
        .fillColor(theme.accent)
        .fontSize(7.5)
        .font(fonts.regular)
        .text(pillTxt, textX + 7, pillY + 2.5, { width: pillW - 14 });
      doc.y = pillY + pillH;
    }

    // Ensure cursor clears the logo height if a logo is present
    doc.y = Math.max(doc.y, startY + (showLogo ? logoH : 0)) + 8;

    // Draw logo (left or right)
    if (showLogo && headerLayout !== 'no-logo') {
      try {
        doc.image(logoBuffer!, logoX, logoY, {
          width: logoW,
          height: logoH,
          fit: [logoW, logoH],
          align: 'center',
          valign: 'center',
        });
      } catch (e) {
        logger.warn(`[Header] Failed to draw logo: ${(e as Error).message}`);
      }
    }
  }

  // Accent divider
  doc
    .moveTo(margin, doc.y)
    .lineTo(margin + contentW, doc.y)
    .lineWidth(1)
    .strokeColor(theme.accentMid)
    .stroke();

  doc.y += 8;
}

// ─────────────────────────────────────────────────────────────────────────────
//  DRAWING: PATIENT BAR
// ─────────────────────────────────────────────────────────────────────────────

export interface PatientBarContext {
  patientName: string;
  rightInfo?: string; // e.g. "Âge : 42 ans  · Sexe : M"
  barHeight?: number;
}

export function drawPatientBar(
  doc: PDFKit.PDFDocument,
  layout: LayoutCtx,
  theme: PdfPalette,
  ctx: PatientBarContext,
): void {
  const { margin, contentW, fonts } = layout;
  const barH = ctx.barHeight ?? 26;
  const barY = doc.y;

  doc.rect(margin, barY, contentW, barH).fill(theme.accentLight);
  doc.rect(margin, barY, 3, barH).fill(theme.accent);

  const centerY = barY + barH / 2;

  doc
    .fillColor(theme.accent)
    .fontSize(9)
    .font(fonts.bold)
    .text(`Patient(e) : ${ctx.patientName}`, margin + 12, centerY - 4, {
      baseline: 'middle',
    });

  if (ctx.rightInfo) {
    doc
      .fillColor(theme.accent)
      .fontSize(9)
      .font(fonts.bold)
      .text(ctx.rightInfo, margin, centerY - 4, {
        align: 'right',
        width: contentW - 12,
        baseline: 'middle',
      });
  }

  doc.y = barY + barH + 10;
}

// ─────────────────────────────────────────────────────────────────────────────
//  DRAWING: SECTION TITLE
//  Small accent bar on left + uppercase bold label.
// ─────────────────────────────────────────────────────────────────────────────

export function drawSectionTitle(
  doc: PDFKit.PDFDocument,
  layout: LayoutCtx,
  theme: PdfPalette,
  title: string,
): void {
  const { margin, fonts } = layout;
  const y = doc.y;
  doc.rect(margin, y + 1, 2, 10).fill(theme.accent);
  doc
    .fillColor(theme.accent)
    .fontSize(8.5)
    .font(fonts.bold)
    .text(title, margin + 8, y + 2.5);
  doc.y += 8;
}

// ─────────────────────────────────────────────────────────────────────────────
//  DRAWING: BODY TEXT
// ─────────────────────────────────────────────────────────────────────────────

export function drawBodyText(
  doc: PDFKit.PDFDocument,
  layout: LayoutCtx,
  text: string,
  fontName: string,
  size: number,
): void {
  const { margin, contentW } = layout;
  doc
    .fillColor(DEFAULT_PALETTE.textDark)
    .fontSize(size)
    .font(fontName)
    .text(san(text), margin, doc.y, { width: contentW });
  doc.y += 10;
}

// ─────────────────────────────────────────────────────────────────────────────
//  DRAWING: STAMP / SIGNATURE BLOCK
// ─────────────────────────────────────────────────────────────────────────────

export interface StampBlockOptions {
  /** Y position to start the block. Defaults to doc.y */
  stampBoxY?: number;
  /** Show two boxes (doctor + pharmacist). Default = false (one box only) */
  twoBoxes?: boolean;
  /** Label for the primary box. Default = "Cachet et signature du médecin" */
  primaryLabel?: string;
  /** Label for the secondary box. Default = "Cachet du pharmacien" */
  secondaryLabel?: string;
  /** Text to print at bottom of primary box (e.g. doctor name) */
  primaryBottomText?: string;
  /** Width of each box. Auto-calculated if twoBoxes=false. */
  boxW?: number;
  /** Height of each box. Default = 55. */
  boxH?: number;
  /** X position of primary box. Defaults to right-aligned. */
  primaryX?: number;
  /**
   * Digitally signed document: a "Signé électroniquement" seal is drawn
   * inside the doctor's box, so the signature is where a reader expects it.
   */
  signature?: { signedAt: Date | string } | null;
  /**
   * The doctor's handwritten signature / stamp images. Printed ONLY when
   * `signature` is set (a valid electronic signature): an unsigned draft never
   * carries the doctor's marks. Single-box mode only.
   */
  images?: { signature?: Buffer | null; stamp?: Buffer | null } | null;
}

function fmtSealDate(d: Date | string): string {
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `le ${p(dt.getDate())}/${p(dt.getMonth() + 1)}/${dt.getFullYear()} à ${p(dt.getHours())}:${p(dt.getMinutes())}`;
}

/** Seal centred in a stamp box (between its label and bottom text). */
function drawSignatureSeal(
  doc: PDFKit.PDFDocument,
  fonts: FontSet,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  signedAt: Date | string,
): void {
  const green = '#15803D';
  const title = 'Signé électroniquement';
  const date = fmtSealDate(signedAt);
  doc.font(fonts.bold).fontSize(7.5);
  const titleW = doc.widthOfString(title);
  const iconR = 4.2;
  const groupW = iconR * 2 + 4 + titleW;
  const cy = boxY + boxH / 2 - 3;
  const gx = boxX + (boxW - groupW) / 2;

  doc.save();
  doc.circle(gx + iconR, cy, iconR).fill(green);
  doc.lineWidth(1.1).strokeColor('#FFFFFF')
    .moveTo(gx + iconR - 2, cy).lineTo(gx + iconR - 0.5, cy + 1.6).lineTo(gx + iconR + 2.2, cy - 1.8).stroke();
  doc.restore();

  doc.fillColor(green).font(fonts.bold).fontSize(7.5)
    .text(title, gx + iconR * 2 + 4, cy - 4, { lineBreak: false });
  if (date) {
    doc.fillColor(DEFAULT_PALETTE.textMuted).font(fonts.regular).fontSize(6.5)
      .text(date, boxX, cy + 6, { width: boxW, align: 'center', lineBreak: false });
  }
}

export function drawStampBlock(
  doc: PDFKit.PDFDocument,
  layout: LayoutCtx,
  theme: PdfPalette,
  opts: StampBlockOptions = {},
): void {
  const { margin, contentW, fonts } = layout;
  const boxH = opts.boxH ?? 55;
  const boxY = opts.stampBoxY ?? doc.y;

  if (opts.twoBoxes) {
    // Two equal boxes side-by-side
    const boxW = opts.boxW ?? (contentW - 12) / 2;
    const leftX = margin;
    const rightX = margin + boxW + 12;

    // Left: doctor stamp
    doc
      .roundedRect(leftX, boxY, boxW, boxH, 4)
      .lineWidth(0.8)
      .strokeColor(DEFAULT_PALETTE.stampBorder)
      .stroke();
    doc
      .fillColor(DEFAULT_PALETTE.textLight)
      .fontSize(7.5)
      .font(fonts.regular)
      .text(opts.primaryLabel ?? 'Cachet du médecin', leftX, boxY + 8, {
        width: boxW,
        align: 'center',
      });

    // Right: pharmacist stamp
    doc
      .roundedRect(rightX, boxY, boxW, boxH, 4)
      .lineWidth(0.8)
      .strokeColor(DEFAULT_PALETTE.stampBorder)
      .stroke();
    doc
      .fillColor(DEFAULT_PALETTE.textLight)
      .fontSize(7.5)
      .font(fonts.regular)
      .text(opts.secondaryLabel ?? 'Cachet du pharmacien', rightX, boxY + 8, {
        width: boxW,
        align: 'center',
      });
  } else {
    // Single box, right-aligned
    const boxW = opts.boxW ?? 150;
    const stampX = opts.primaryX ?? margin + contentW - boxW;

    doc
      .roundedRect(stampX, boxY, boxW, boxH, 4)
      .lineWidth(0.8)
      .strokeColor(DEFAULT_PALETTE.stampBorder)
      .stroke();

    doc
      .fillColor(DEFAULT_PALETTE.textLight)
      .fontSize(7.5)
      .font(fonts.regular)
      .text(
        opts.primaryLabel ?? 'Cachet et signature du médecin',
        stampX,
        boxY + 6,
        { width: boxW, align: 'center' },
      );

    if (opts.primaryBottomText) {
      doc
        .fillColor(theme.accent)
        .fontSize(8)
        .font(fonts.bold)
        .text(opts.primaryBottomText, stampX, boxY + boxH - 16, {
          width: boxW,
          align: 'center',
        });
    }
  }


  // Signed document: seal inside the doctor's box (left box in two-box mode).
  const hasImages =
    !opts.twoBoxes && !!opts.signature?.signedAt && !!(opts.images?.signature || opts.images?.stamp);
  if (opts.signature?.signedAt && !hasImages) {
    const sealW = opts.twoBoxes ? (opts.boxW ?? (contentW - 12) / 2) : (opts.boxW ?? 150);
    const sealX = opts.twoBoxes ? margin : (opts.primaryX ?? margin + contentW - sealW);
    drawSignatureSeal(doc, fonts, sealX, boxY, sealW, boxH, opts.signature.signedAt);
  }
  if (hasImages) {
    // Stamp on the left half, signature on the right half, between the label
    // and the doctor's name; the electronic seal goes just under the box.
    const boxW = opts.boxW ?? 150;
    const boxX = opts.primaryX ?? margin + contentW - boxW;
    const areaTop = boxY + 15;
    const areaH = boxH - 15 - (opts.primaryBottomText ? 17 : 4);
    const cells = [opts.images!.stamp, opts.images!.signature].filter(Boolean) as Buffer[];
    const cellW = (boxW - 8) / cells.length;
    cells.forEach((img, i) => {
      try {
        doc.image(img, boxX + 4 + i * cellW, areaTop, {
          fit: [cellW - 4, areaH],
          align: 'center',
          valign: 'center',
        });
      } catch {
        /* unreadable image: the seal below still proves the signature */
      }
    });
    drawSignatureSeal(doc, fonts, boxX, boxY + boxH - 2, boxW, 22, opts.signature!.signedAt);
    doc.y = boxY + boxH + 24;
    return;
  }
  doc.y = boxY + boxH + 8;
}

export interface StampRowBox {
  label: string;
  /** Images drawn side by side inside the box (e.g. stamp + signature). */
  images?: Array<Buffer | null | undefined>;
  /** Digitally signed: an electronic-signature seal goes in this box. */
  signedAt?: Date | string | null;
}

/**
 * A row of N equal stamp boxes (e.g. doctor | facility | pharmacist). Images
 * fill the box under its label; a signed box also gets a compact one-line
 * "Signé électroniquement" seal at its bottom (or the full seal when the box
 * has no image). Keeps the row height = boxH, so page layouts do not move.
 */
export function drawStampRow(
  doc: PDFKit.PDFDocument,
  layout: LayoutCtx,
  boxes: StampRowBox[],
  opts: { y?: number; boxH?: number; gap?: number } = {},
): void {
  const { margin, contentW, fonts } = layout;
  const gap = opts.gap ?? 8;
  const boxH = opts.boxH ?? 58;
  const boxY = opts.y ?? doc.y;
  const boxW = (contentW - gap * (boxes.length - 1)) / boxes.length;

  boxes.forEach((box, i) => {
    const x = margin + i * (boxW + gap);
    doc.roundedRect(x, boxY, boxW, boxH, 4).lineWidth(0.8).strokeColor(DEFAULT_PALETTE.stampBorder).stroke();
    doc.fillColor(DEFAULT_PALETTE.textLight).fontSize(7).font(fonts.regular)
      .text(box.label, x + 2, boxY + 5, { width: boxW - 4, align: 'center', lineBreak: false, ellipsis: true });

    const imgs = (box.images ?? []).filter(Boolean) as Buffer[];
    if (!imgs.length) {
      if (box.signedAt) drawSignatureSeal(doc, fonts, x, boxY, boxW, boxH, box.signedAt);
      return;
    }
    const sealH = box.signedAt ? 10 : 0;
    const areaTop = boxY + 14;
    const areaH = boxH - 14 - 3 - sealH;
    const cellW = (boxW - 6) / imgs.length;
    imgs.forEach((img, k) => {
      try {
        doc.image(img, x + 3 + k * cellW, areaTop, { fit: [cellW - 3, areaH], align: 'center', valign: 'center' });
      } catch {
        /* unreadable image: the electronic signature still proves it */
      }
    });
    if (box.signedAt) drawCompactSeal(doc, fonts, x, boxY + boxH - sealH - 2, boxW, box.signedAt);
  });
  doc.y = boxY + boxH + 8;
}

/** One-line seal for boxes that also hold images. */
function drawCompactSeal(doc: PDFKit.PDFDocument, fonts: FontSet, x: number, y: number, w: number, signedAt: Date | string) {
  const green = '#15803D';
  const dt = new Date(signedAt);
  const p = (n: number) => String(n).padStart(2, '0');
  const text = isNaN(dt.getTime())
    ? 'Signé électroniquement'
    : `Signé électroniquement · ${p(dt.getDate())}/${p(dt.getMonth() + 1)}/${dt.getFullYear()}`;
  doc.font(fonts.bold).fontSize(5.8);
  const r = 2.6;
  const tw = doc.widthOfString(text);
  const gx = x + (w - (r * 2 + 3 + tw)) / 2;
  const cy = y + 4;
  doc.save();
  doc.circle(gx + r, cy, r).fill(green);
  doc.lineWidth(0.8).strokeColor('#FFFFFF')
    .moveTo(gx + r - 1.3, cy).lineTo(gx + r - 0.3, cy + 1).lineTo(gx + r + 1.4, cy - 1.2).stroke();
  doc.restore();
  doc.fillColor(green).font(fonts.bold).fontSize(5.8).text(text, gx + r * 2 + 3, cy - 2.6, { lineBreak: false });
}

// ─────────────────────────────────────────────────────────────────────────────
//  DRAWING: QR BLOCK (bottom-left)
//  Identical layout to ancillary-order QR — reused by all document types.
// ─────────────────────────────────────────────────────────────────────────────

export function drawQrBlock(
  doc: PDFKit.PDFDocument,
  layout: LayoutCtx,
  qrBuffer: Buffer,
  anchorY: number,
  caption = 'Vérifiable en ligne',
  qrSize = 50,
  /** Left edge (default: the page margin); lets two QR codes sit side by side. */
  x?: number,
): void {
  const margin = x ?? layout.margin;
  // The QR sits beside other content (stamp boxes, footer): drawing it must
  // never move the layout cursor, or the following blocks get pushed down —
  // sometimes onto an extra, almost empty page.
  const savedY = doc.y;
  doc.image(qrBuffer, margin, anchorY, { width: qrSize, height: qrSize });
  doc
    .fillColor(DEFAULT_PALETTE.textLight)
    .fontSize(6)
    .font('Helvetica')
    .text(caption, margin - 2, anchorY + qrSize + 2, {
      width: qrSize + 4,
      align: 'center',
      lineBreak: false,
    });
  doc.y = savedY;
}

// ─────────────────────────────────────────────────────────────────────────────
//  DRAWING: FOOTER
//  Thin divider + reference number (left) + print timestamp (right).
// ─────────────────────────────────────────────────────────────────────────────

export interface FooterContext {
  refText: string; // e.g. prescription number or letter token
  customText?: string; // optional centre/disclaimer text
}

export function drawFooter(
  doc: PDFKit.PDFDocument,
  layout: LayoutCtx,
  ctx: FooterContext,
): void {
  const { margin, contentW, fonts } = layout;

  doc
    .moveTo(margin, doc.y)
    .lineTo(margin + contentW, doc.y)
    .lineWidth(0.4)
    .strokeColor(DEFAULT_PALETTE.divider)
    .stroke();
  doc.y += 5;

  if (ctx.customText) {
    doc
      .fillColor(DEFAULT_PALETTE.textLight)
      .fontSize(6.5)
      .font(fonts.italic)
      .text(ctx.customText, margin, doc.y, {
        width: contentW,
        align: 'left',
      });
    doc.y += 8;
  }

  const rowY = doc.y;
  doc
    .fillColor(DEFAULT_PALETTE.textLight)
    .fontSize(7)
    .font('Courier')
    .text(ctx.refText, margin, rowY, { lineBreak: false });

  const stamp = `Impression : ${format(new Date(), 'dd/MM/yyyy HH:mm')}`;
  doc.fontSize(7).font('Helvetica');
  const stampW = doc.widthOfString(stamp);
  doc
    .fillColor(DEFAULT_PALETTE.textLight)
    .text(stamp, margin + contentW - stampW, rowY, { lineBreak: false });
}
