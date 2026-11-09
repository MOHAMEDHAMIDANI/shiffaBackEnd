/**
 * Rich-text (HTML) → PDFKit renderer for clinical notes.
 *
 * Renders exactly what the frontend NoteEditor (TipTap) can produce:
 *   headings h1–h3 · paragraphs with text-align · bold / italic / underline /
 *   strike / highlight / text colour / inline code · bullet, ordered and task
 *   (checkbox) lists, nested · blockquote · code block · horizontal rule ·
 *   tables with header rows and colspan · hard line breaks.
 *
 * Self-contained (no HTML parser dependency): TipTap emits small, well-formed
 * HTML, which the tolerant tokenizer below handles.
 */
import { FontSet, san } from './pdf-theme';

// ═══════════════════════════════════════════════════════════════════════════
//  PARSING
// ═══════════════════════════════════════════════════════════════════════════

export type HNode =
  | { type: 'text'; text: string }
  | { type: 'el'; tag: string; attrs: Record<string, string>; children: HNode[] };

type HEl = Extract<HNode, { type: 'el' }>;

const VOID_TAGS = new Set([
  'br', 'hr', 'img', 'input', 'col', 'meta', 'link', 'wbr', 'source', 'area', 'base', 'embed', 'param', 'track',
]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', Eacute: 'É', Egrave: 'È', Ecirc: 'Ê',
  agrave: 'à', acirc: 'â', auml: 'ä', Agrave: 'À', Acirc: 'Â',
  ccedil: 'ç', Ccedil: 'Ç', icirc: 'î', iuml: 'ï', ocirc: 'ô', ouml: 'ö', ugrave: 'ù', ucirc: 'û', uuml: 'ü',
  oelig: 'œ', OElig: 'Œ', laquo: '«', raquo: '»', deg: '°', times: '×', divide: '÷', plusmn: '±',
  middot: '·', bull: '•', hellip: '…', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', euro: '€', micro: 'µ', sup2: '²', sup3: '³',
  le: '≤', ge: '≥', copy: '©', reg: '®', trade: '™', para: '¶', sect: '§',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return NAMED_ENTITIES[e] ?? m;
  });
}

function parseAttrs(src: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([^\s=/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/** Tolerant HTML tokenizer → tree. Unknown/mismatched closing tags are ignored. */
export function parseHtml(html: string): HNode[] {
  const root: HEl = { type: 'el', tag: '#root', attrs: {}, children: [] };
  const stack: HEl[] = [root];
  const src = (html || '').replace(/<!--[\s\S]*?-->/g, '');
  const tagRe = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([^>]*)>/g;
  let last = 0;
  let m: RegExpExecArray | null;
  const top = () => stack[stack.length - 1];

  while ((m = tagRe.exec(src))) {
    if (m.index > last) {
      top().children.push({ type: 'text', text: decodeEntities(src.slice(last, m.index)) });
    }
    last = tagRe.lastIndex;
    const [, closing, rawTag, rest] = m;
    const tag = rawTag.toLowerCase();
    if (closing) {
      const idx = stack.map((n) => n.tag).lastIndexOf(tag);
      if (idx > 0) stack.length = idx;
      continue;
    }
    const el: HEl = { type: 'el', tag, attrs: parseAttrs(rest), children: [] };
    top().children.push(el);
    if (!VOID_TAGS.has(tag) && !/\/\s*$/.test(rest)) stack.push(el);
  }
  if (last < src.length) {
    top().children.push({ type: 'text', text: decodeEntities(src.slice(last)) });
  }
  return root.children;
}

export function textContent(nodes: HNode[]): string {
  return nodes
    .map((n) => (n.type === 'text' ? n.text : n.tag === 'br' ? '\n' : textContent(n.children)))
    .join('');
}

/** Plain-text version of note HTML (for places that cannot render rich text). */
export function htmlToPlainText(html: string): string {
  const walk = (nodes: HNode[]): string =>
    nodes
      .map((n) => {
        if (n.type === 'text') return n.text.replace(/\s+/g, ' ');
        if (n.tag === 'br') return '\n';
        const inner = walk(n.children);
        if (n.tag === 'li') return `\n- ${inner.trim()}`;
        if (['p', 'h1', 'h2', 'h3', 'h4', 'div', 'blockquote', 'pre', 'tr', 'table', 'ul', 'ol'].includes(n.tag)) return `\n${inner}\n`;
        if (n.tag === 'td' || n.tag === 'th') return `${inner.trim()}\t`;
        return inner;
      })
      .join('');
  return walk(parseHtml(html)).replace(/\n{3,}/g, '\n\n').trim();
}

// ═══════════════════════════════════════════════════════════════════════════
//  AUTO-GENERATED VISIT SUMMARY
//  The consultation page can insert motif / diagnoses / chronic conditions
//  into the note ("Insérer motif & diagnostics"). The consultation report
//  already has dedicated sections for those, so they are removed from the
//  note there to avoid printing everything twice.
// ═══════════════════════════════════════════════════════════════════════════

const norm = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[\s:]+$/g, '').replace(/\s+/g, ' ').trim();

const AUTO_SUMMARY_LABELS: Record<string, 'next-p' | 'next-list' | 'self'> = {
  'MOTIF DE CONSULTATION': 'next-p',
  'ANTECEDENTS & AFFECTIONS CHRONIQUES': 'next-list',
  'DIAGNOSTIC(S) RETENU(S)': 'next-list',
  'EXAMEN CLINIQUE & OBSERVATIONS': 'self',
};

const isEl = (n: HNode | undefined, tags: string[]): n is HEl =>
  !!n && n.type === 'el' && tags.includes(n.tag);

/** A `<p><strong>LABEL :</strong></p>` block inserted by the consultation page. */
function autoLabelOf(n: HNode): keyof typeof AUTO_SUMMARY_LABELS | null {
  if (!isEl(n, ['p'])) return null;
  const meaningful = n.children.filter((c) => !(c.type === 'text' && !c.text.trim()));
  if (meaningful.length !== 1 || !isEl(meaningful[0], ['strong', 'b'])) return null;
  const label = norm(textContent(meaningful[0].children));
  return label in AUTO_SUMMARY_LABELS ? (label as keyof typeof AUTO_SUMMARY_LABELS) : null;
}

export function stripAutoVisitSummary(nodes: HNode[]): HNode[] {
  const blocks = nodes.filter((n) => !(n.type === 'text' && !n.text.trim()));
  const out: HNode[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const label = autoLabelOf(blocks[i]);
    if (!label) {
      out.push(blocks[i]);
      continue;
    }
    const mode = AUTO_SUMMARY_LABELS[label];
    if (mode === 'next-p' && isEl(blocks[i + 1], ['p'])) i++;
    else if (mode === 'next-list' && isEl(blocks[i + 1], ['ul', 'ol'])) i++;
  }
  return out;
}

/** True when the HTML has no visible content (e.g. `<p></p>`). */
export function isEmptyRichText(nodes: HNode[]): boolean {
  const visit = (ns: HNode[]): boolean =>
    ns.some((n) =>
      n.type === 'text' ? n.text.trim().length > 0 : ['hr', 'table', 'img'].includes(n.tag) || visit(n.children),
    );
  return !visit(nodes);
}

// ═══════════════════════════════════════════════════════════════════════════
//  RENDERING
// ═══════════════════════════════════════════════════════════════════════════

export interface RichTextOptions {
  x: number;
  width: number;
  fonts: FontSet;
  /** Accent colour (headings markers, table header tint). */
  accent: string;
  accentLight: string;
  fontSize?: number;
  textColor?: string;
  mutedColor?: string;
  /** Lowest y content may reach on a page before breaking. */
  bottom: number;
  /** y to continue at after a page break. */
  top: number;
}

interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  color?: string;
  highlight?: boolean;
}

interface Ctx extends Required<Omit<RichTextOptions, 'x' | 'width'>> {
  doc: PDFKit.PDFDocument;
  y: number;
}

function styleOf(attrs: Record<string, string>, prop: string): string | null {
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i').exec(attrs.style || '');
  return m ? m[1].trim() : null;
}

function cssColorToHex(v: string | null): string | undefined {
  if (!v) return undefined;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const h = hex[1];
    return h.length === 3 ? `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}` : `#${h}`;
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(v);
  if (rgb) {
    return '#' + [rgb[1], rgb[2], rgb[3]].map((n) => Math.min(255, +n).toString(16).padStart(2, '0')).join('');
  }
  return undefined;
}

function alignOf(el: HEl): 'left' | 'center' | 'right' | 'justify' {
  const a = (styleOf(el.attrs, 'text-align') || '').toLowerCase();
  return a === 'center' || a === 'right' || a === 'justify' ? a : 'left';
}

/** Inline content → styled runs (whitespace collapsed like a browser). */
function collectRuns(nodes: HNode[], base: Run = { text: '' }): Run[] {
  const runs: Run[] = [];
  for (const n of nodes) {
    if (n.type === 'text') {
      const t = n.text.replace(/[ \t\r\n\f]+/g, ' ');
      if (t) runs.push({ ...base, text: t });
      continue;
    }
    if (n.tag === 'br') { runs.push({ ...base, text: '\n' }); continue; }
    if (['ul', 'ol', 'table', 'pre', 'blockquote', 'hr', 'label', 'input'].includes(n.tag)) continue;
    const s: Run = { ...base, text: '' };
    if (n.tag === 'strong' || n.tag === 'b') s.bold = true;
    if (n.tag === 'em' || n.tag === 'i') s.italic = true;
    if (n.tag === 'u') s.underline = true;
    if (n.tag === 's' || n.tag === 'del' || n.tag === 'strike') s.strike = true;
    if (n.tag === 'code') s.code = true;
    if (n.tag === 'mark') s.highlight = true;
    if (n.tag === 'th') s.bold = true;
    const color = cssColorToHex(styleOf(n.attrs, 'color'));
    if (color) s.color = color;
    runs.push(...collectRuns(n.children, s));
  }
  return runs;
}

/** Trim edges, merge neighbours with identical style, sanitise for PDF fonts. */
function tidyRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    const text = san(r.text.replace(/ /g, ' ')).replace(/ *\n */g, '\n');
    if (!text) continue;
    const prev = out[out.length - 1];
    const same =
      prev && prev.bold === r.bold && prev.italic === r.italic && prev.underline === r.underline &&
      prev.strike === r.strike && prev.code === r.code && prev.color === r.color && prev.highlight === r.highlight;
    if (same) prev.text += text;
    else out.push({ ...r, text });
  }
  if (out.length) {
    out[0].text = out[0].text.replace(/^ +/, '');
    out[out.length - 1].text = out[out.length - 1].text.replace(/ +$/, '');
  }
  return out.filter((r) => r.text.length > 0);
}

function fontFor(ctx: Ctx, r: Run): string {
  if (r.code) return 'Courier';
  if (r.bold && r.italic) return ctx.fonts.boldItalic;
  if (r.bold) return ctx.fonts.bold;
  if (r.italic) return ctx.fonts.italic;
  return ctx.fonts.regular;
}

function ensureSpace(ctx: Ctx, h: number) {
  if (ctx.y + h > ctx.bottom) {
    ctx.doc.addPage();
    ctx.y = ctx.top;
  }
}

function runsHeight(ctx: Ctx, runs: Run[], width: number, size: number): number {
  const { doc } = ctx;
  doc.font(ctx.fonts.bold).fontSize(size);
  return doc.heightOfString(runs.map((r) => r.text).join(''), { width, lineGap: 2 });
}

/** Draw runs at (x, ctx.y); PDFKit wraps lines and breaks pages for long text. */
function drawRuns(
  ctx: Ctx,
  runs: Run[],
  x: number,
  width: number,
  size: number,
  align: 'left' | 'center' | 'right' | 'justify',
  baseColor: string,
  breakPages = true,
) {
  const { doc } = ctx;
  if (breakPages) ensureSpace(ctx, Math.min(runsHeight(ctx, runs, width, size), size * 3));
  runs.forEach((r, i) => {
    const continued = i < runs.length - 1;
    doc
      .font(fontFor(ctx, r))
      .fontSize(r.code ? size - 0.5 : size)
      .fillColor(r.color || (r.highlight ? '#92400E' : baseColor));
    const opts = { continued, underline: !!r.underline, strike: !!r.strike, lineGap: 2 } as any;
    if (i === 0) doc.text(r.text, x, ctx.y, { ...opts, width, align });
    else doc.text(r.text, opts);
  });
  ctx.y = doc.y;
}

function renderBlocks(
  ctx: Ctx,
  nodes: HNode[],
  x: number,
  width: number,
  inherit: { color?: string; italic?: boolean; listDepth?: number } = {},
) {
  const size = ctx.fontSize;
  const color = inherit.color || ctx.textColor;
  let inline: HNode[] = [];

  const flushInline = () => {
    if (!inline.length) return;
    const runs = tidyRuns(collectRuns(inline, { text: '', italic: inherit.italic }));
    inline = [];
    if (runs.length) {
      drawRuns(ctx, runs, x, width, size, 'left', color);
      ctx.y += 3;
    }
  };

  for (const n of nodes) {
    if (n.type === 'text' || !BLOCK_TAGS.has(n.tag)) {
      inline.push(n);
      continue;
    }
    flushInline();
    renderBlock(ctx, n, x, width, inherit);
  }
  flushInline();
}

const BLOCK_TAGS = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'hr', 'table', 'div', 'section',
]);

function renderBlock(
  ctx: Ctx,
  el: HEl,
  x: number,
  width: number,
  inherit: { color?: string; italic?: boolean; listDepth?: number },
) {
  const { doc } = ctx;
  const size = ctx.fontSize;
  const color = inherit.color || ctx.textColor;

  switch (el.tag) {
    case 'p': {
      const runs = tidyRuns(collectRuns(el.children, { text: '', italic: inherit.italic }));
      if (!runs.length) { ctx.y += size * 0.7; return; } // empty paragraph = blank line
      drawRuns(ctx, runs, x, width, size, alignOf(el), color);
      ctx.y += 3;
      return;
    }
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': {
      const hSize = el.tag === 'h1' ? size + 4 : el.tag === 'h2' ? size + 2.5 : size + 1.5;
      const runs = tidyRuns(collectRuns(el.children, { text: '', bold: true }));
      if (!runs.length) return;
      ctx.y += 4;
      ensureSpace(ctx, hSize * 2.5); // keep a heading with the line after it
      drawRuns(ctx, runs, x, width, hSize, alignOf(el), '#0F172A', false);
      ctx.y += 3;
      return;
    }
    case 'ul': case 'ol': {
      renderList(ctx, el, x, width, inherit);
      ctx.y += 2;
      return;
    }
    case 'blockquote': {
      const startY = ctx.y;
      const startPage = doc.page;
      renderBlocks(ctx, el.children, x + 10, width - 10, { ...inherit, italic: true, color: ctx.mutedColor });
      const barTop = doc.page === startPage ? startY : ctx.top;
      doc.rect(x + 1, barTop, 2, Math.max(4, ctx.y - barTop - 3)).fill(ctx.accent);
      ctx.y += 2;
      return;
    }
    case 'pre': {
      const raw = san(textContent(el.children).replace(/ /g, ' ')).replace(/\s+$/, '');
      if (!raw) return;
      const codeSize = size - 1;
      doc.font('Courier').fontSize(codeSize);
      const h = doc.heightOfString(raw, { width: width - 12, lineGap: 1 }) + 8;
      ensureSpace(ctx, Math.min(h, 60));
      if (ctx.y + h <= ctx.bottom) doc.roundedRect(x, ctx.y, width, h, 3).fill('#F1F5F9');
      doc.fillColor('#334155').font('Courier').fontSize(codeSize)
        .text(raw, x + 6, ctx.y + 4, { width: width - 12, lineGap: 1 });
      ctx.y = doc.y + 6;
      return;
    }
    case 'hr': {
      ensureSpace(ctx, 10);
      ctx.y += 4;
      doc.moveTo(x, ctx.y).lineTo(x + width, ctx.y).lineWidth(0.6).strokeColor('#CBD5E1').stroke();
      ctx.y += 6;
      return;
    }
    case 'table': {
      renderTable(ctx, el, x, width);
      return;
    }
    default: // div, section, li outside a list…
      renderBlocks(ctx, el.children, x, width, inherit);
  }
}

function renderList(
  ctx: Ctx,
  list: HEl,
  x: number,
  width: number,
  inherit: { color?: string; italic?: boolean; listDepth?: number },
) {
  const { doc } = ctx;
  const size = ctx.fontSize;
  const depth = inherit.listDepth ?? 0;
  const ordered = list.tag === 'ol';
  const isTask = list.attrs['data-type'] === 'taskList';
  const indent = ordered ? 16 : 12;
  const start = parseInt(list.attrs.start || '1', 10) || 1;
  const items = list.children.filter((c): c is HEl => isEl(c, ['li']));

  items.forEach((li, idx) => {
    ensureSpace(ctx, size * 1.6);
    const markerY = ctx.y;
    const markerPage = doc.page;
    const color = inherit.color || ctx.textColor;

    // Task items: <label><input type=checkbox></label><div>…content…</div>
    let content: HNode[] = li.children;
    if (isTask) {
      const div = li.children.find((c) => isEl(c, ['div']));
      content = div && div.type === 'el' ? div.children : li.children.filter((c) => !isEl(c, ['label']));
    }

    renderBlocks(ctx, content, x + indent, width - indent, { ...inherit, listDepth: depth + 1 });

    // Marker drawn after the content so it lands on the item's first line
    // (unless the item started a new page, where it moved to the top).
    const my = (doc.page === markerPage ? markerY : ctx.top) + size * 0.5;
    const mx = x + 3;
    doc.save();
    if (isTask) {
      const checked = li.attrs['data-checked'] === 'true';
      doc.lineWidth(0.8).strokeColor('#64748B').rect(mx - 1, my - 4, 7, 7).stroke();
      if (checked) {
        doc.lineWidth(1.1).strokeColor(ctx.accent)
          .moveTo(mx + 0.5, my - 0.5).lineTo(mx + 2.2, my + 1.6).lineTo(mx + 5, my - 2.8).stroke();
      }
    } else if (ordered) {
      doc.font(ctx.fonts.regular).fontSize(size).fillColor(color)
        .text(`${start + idx}.`, x, my - size * 0.5, { width: indent - 3, align: 'right', lineBreak: false });
    } else if (depth % 3 === 0) {
      doc.circle(mx + 1.5, my, 1.5).fill(color);
    } else if (depth % 3 === 1) {
      doc.circle(mx + 1.5, my, 1.5).lineWidth(0.7).strokeColor(color).stroke();
    } else {
      doc.rect(mx, my - 1.3, 2.8, 2.8).fill(color);
    }
    doc.restore();
  });
}

function renderTable(ctx: Ctx, table: HEl, x: number, width: number) {
  const { doc } = ctx;
  const size = ctx.fontSize - 0.5;
  const pad = 4;

  // Rows from thead / tbody / tfoot or directly under <table>
  const rows: HEl[] = [];
  const collect = (nodes: HNode[]) =>
    nodes.forEach((n) => {
      if (n.type !== 'el') return;
      if (n.tag === 'tr') rows.push(n);
      else if (['thead', 'tbody', 'tfoot'].includes(n.tag)) collect(n.children);
    });
  collect(table.children);
  if (!rows.length) return;

  const cellsOf = (tr: HEl) => tr.children.filter((c): c is HEl => isEl(c, ['td', 'th']));
  const span = (c: HEl) => Math.max(1, parseInt(c.attrs.colspan || '1', 10) || 1);
  const nCols = Math.max(...rows.map((r) => cellsOf(r).reduce((s, c) => s + span(c), 0)), 1);
  const colW = width / nCols;

  // Cell content → runs (paragraphs/list items become separate lines)
  const cellRuns = (cell: HEl): Run[] => {
    const lines: Run[][] = [];
    const walk = (nodes: HNode[], bullet = '') => {
      let inline: HNode[] = [];
      const flush = () => {
        if (!inline.length) return;
        const r = tidyRuns(collectRuns(inline, { text: '', bold: cell.tag === 'th' }));
        if (r.length) { if (bullet) r.unshift({ text: bullet }); lines.push(r); }
        inline = [];
      };
      for (const n of nodes) {
        if (n.type === 'el' && ['p', 'h1', 'h2', 'h3', 'div'].includes(n.tag)) { flush(); walk(n.children, bullet); }
        else if (n.type === 'el' && (n.tag === 'ul' || n.tag === 'ol')) {
          flush();
          n.children.filter((c): c is HEl => isEl(c, ['li'])).forEach((li, i) =>
            walk(li.children, n.tag === 'ol' ? `${i + 1}. ` : '- '));
        } else inline.push(n);
      }
      flush();
    };
    walk(cell.children);
    return lines.flatMap((l, i) => (i ? [{ text: '\n' }, ...l] : l));
  };

  const headerRow = cellsOf(rows[0]).length > 0 && cellsOf(rows[0]).every((c) => c.tag === 'th') ? rows[0] : null;

  const measureRow = (tr: HEl) => {
    let h = size + pad * 2;
    for (const c of cellsOf(tr)) {
      const runs = cellRuns(c);
      if (!runs.length) continue;
      doc.font(ctx.fonts.bold).fontSize(size);
      const w = colW * span(c) - pad * 2;
      h = Math.max(h, doc.heightOfString(runs.map((r) => r.text).join(''), { width: w, lineGap: 2 }) + pad * 2);
    }
    return h;
  };

  const drawRow = (tr: HEl) => {
    const h = measureRow(tr);
    if (ctx.y + h > ctx.bottom) {
      doc.addPage();
      ctx.y = ctx.top;
      if (headerRow && tr !== headerRow) drawRow(headerRow); // repeat header on new page
    }
    const top = ctx.y;
    let cx = x;
    for (const c of cellsOf(tr)) {
      const w = colW * span(c);
      if (c.tag === 'th') doc.rect(cx, top, w, h).fill(ctx.accentLight);
      doc.rect(cx, top, w, h).lineWidth(0.5).strokeColor('#CBD5E1').stroke();
      const runs = cellRuns(c);
      if (runs.length) {
        ctx.y = top + pad;
        drawRuns(ctx, runs, cx + pad, w - pad * 2, size, alignOf(c), ctx.textColor, false);
      }
      cx += w;
    }
    ctx.y = top + h;
  };

  ctx.y += 2;
  rows.forEach(drawRow);
  ctx.y += 6;
}

/**
 * Render note HTML at (opts.x, startY). Returns the y after the content.
 * Pass `dropAutoSummary` in the consultation report, which already prints
 * motif / diagnoses in their own sections.
 */
export function renderRichText(
  doc: PDFKit.PDFDocument,
  html: string,
  startY: number,
  opts: RichTextOptions & { dropAutoSummary?: boolean },
): number {
  let nodes = parseHtml(html);
  if (opts.dropAutoSummary) nodes = stripAutoVisitSummary(nodes);
  if (isEmptyRichText(nodes)) return startY;

  const ctx: Ctx = {
    doc,
    y: startY,
    fonts: opts.fonts,
    accent: opts.accent,
    accentLight: opts.accentLight,
    fontSize: opts.fontSize ?? 9,
    textColor: opts.textColor ?? '#1E293B',
    mutedColor: opts.mutedColor ?? '#475569',
    bottom: opts.bottom,
    top: opts.top,
  };
  renderBlocks(ctx, nodes, opts.x, opts.width);
  return ctx.y;
}

/** Whether note HTML still has content once the auto visit summary is removed. */
export function hasRichContent(html: string | null | undefined, dropAutoSummary = false): boolean {
  if (!html) return false;
  let nodes = parseHtml(html);
  if (dropAutoSummary) nodes = stripAutoVisitSummary(nodes);
  return !isEmptyRichText(nodes);
}
