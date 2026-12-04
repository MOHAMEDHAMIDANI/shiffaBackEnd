import * as fs from 'fs';
import * as path from 'path';
import { Logger } from '@nestjs/common';

const logger = new Logger('PdfFonts');

/**
 * Real fonts inside every PDF we generate.
 *
 * pdfkit's standard "Helvetica" / "Courier" are NOT embedded: each viewer (browser, phone,
 * printer driver) draws them with whatever font it has, with other letter widths → letters
 * spread apart, dots and slashes missing ("Cab ine tM éd ica", "2334 00 DZD").
 *
 * embedFonts(doc) registers the standard names to Arimo (metric-compatible with Helvetica /
 * Arial) and Cousine (with Courier), SIL OFL fonts shipped in src/assets/fonts. pdfkit looks
 * up registered names before its built-in ones, so every `doc.font('Helvetica-Bold')` in the
 * generators now embeds a subset of a complete font — same layout, same look everywhere.
 */
const FONT_FILES: Record<string, string> = {
  Helvetica: 'Arimo-Regular.ttf',
  'Helvetica-Bold': 'Arimo-Bold.ttf',
  'Helvetica-Oblique': 'Arimo-Italic.ttf',
  'Helvetica-BoldOblique': 'Arimo-BoldItalic.ttf',
  // Times is rarely used: Arimo keeps it readable instead of a substituted serif
  'Times-Roman': 'Arimo-Regular.ttf',
  'Times-Bold': 'Arimo-Bold.ttf',
  'Times-Italic': 'Arimo-Italic.ttf',
  'Times-BoldItalic': 'Arimo-BoldItalic.ttf',
  Courier: 'Cousine-Regular.ttf',
  'Courier-Bold': 'Cousine-Bold.ttf',
  'Courier-Oblique': 'Cousine-Regular.ttf',
  'Courier-BoldOblique': 'Cousine-Bold.ttf',
};

/**
 * Where the TTF files are: next to the compiled code (dist/src/assets/fonts, copied by
 * nest-cli assets) or in the sources (src/assets/fonts: ts-node, jest, and `nest start --watch`
 * when the build did not copy them). The first folder that has the regular font wins.
 */
const FONT_DIRS = [
  path.join(__dirname, '..', '..', 'assets', 'fonts'),
  path.join(process.cwd(), 'src', 'assets', 'fonts'),
  path.join(process.cwd(), 'dist', 'src', 'assets', 'fonts'),
];
function fontDir(): string | null {
  return FONT_DIRS.find((d) => fs.existsSync(path.join(d, FONT_FILES.Helvetica))) ?? null;
}

let cache: Map<string, Buffer> | null = null;
function fontBuffers(): Map<string, Buffer> {
  if (cache) return cache;
  cache = new Map();
  const dir = fontDir();
  if (!dir) {
    // Never silent: without these files every PDF shows spread letters in viewers
    logger.error(`PDF fonts not found (looked in ${FONT_DIRS.join(', ')}): PDFs fall back to non-embedded Helvetica`);
    return cache;
  }
  logger.log(`PDF fonts embedded from ${dir} (Arimo / Cousine)`);
  const byFile = new Map<string, Buffer>();
  for (const [name, file] of Object.entries(FONT_FILES)) {
    try {
      let buf = byFile.get(file);
      if (!buf) {
        buf = fs.readFileSync(path.join(dir, file));
        byFile.set(file, buf);
      }
      cache.set(name, buf);
    } catch (e: any) {
      logger.error(`PDF font ${file} unreadable in ${dir}: ${e?.message}`);
    }
  }
  return cache;
}

/** Register the embedded fonts on a new document and make Helvetica (Arimo) the default. */
export function embedFonts<T extends PDFKit.PDFDocument>(doc: T): T {
  const fonts = fontBuffers();
  // The constructor already loaded the standard "Helvetica" and cached it under that name:
  // drop the cached standard fonts, or font('Helvetica') would keep returning them.
  const cached = (doc as any)._fontFamilies as Record<string, unknown> | undefined;
  for (const [name, buf] of fonts) {
    doc.registerFont(name, buf);
    if (cached) delete cached[name];
  }
  if (fonts.has('Helvetica')) doc.font('Helvetica');
  return doc;
}
