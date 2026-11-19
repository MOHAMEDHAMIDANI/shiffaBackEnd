import { HNode, parseHtml } from '../pdf/rich-text';

/**
 * Server-side allow-list sanitiser for rich text produced by the TipTap
 * editor (clinical notes, radiology reports). Mirrors the frontend
 * `utils/richNote.ts` lists so what the browser shows, the PDF prints and the
 * signature covers are the same markup. Keeps formatting, lists, tables and
 * task checkboxes; drops scripts, event handlers, links, images, unknown tags
 * (their text is kept) and unknown styles.
 */
const ALLOWED_TAGS = new Set([
  'p', 'br', 'h1', 'h2', 'h3', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'strike', 'mark', 'code', 'pre',
  'span', 'ul', 'ol', 'li', 'blockquote', 'hr', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'colgroup', 'col', 'div', 'label', 'input',
]);
const DROP_WITH_CONTENT = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript', 'svg', 'math', 'head', 'title',
]);
const ALLOWED_ATTRS = new Set(['colspan', 'rowspan', 'data-type', 'data-checked', 'start', 'type', 'checked']);
const ALLOWED_STYLES = new Set(['text-align', 'color', 'background-color']);
const VOID = new Set(['br', 'hr', 'col', 'input']);

export const MAX_RICH_HTML_LENGTH = 200_000;

const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s: string) => escText(s).replace(/"/g, '&quot;');

function cleanStyle(value: string): string {
  return value
    .split(';')
    .map((d) => d.trim())
    .filter((d) => {
      const i = d.indexOf(':');
      if (i < 0) return false;
      const prop = d.slice(0, i).trim().toLowerCase();
      const val = d.slice(i + 1).trim().toLowerCase();
      return ALLOWED_STYLES.has(prop) && !/url\(|expression|javascript:|[<>"]/.test(val);
    })
    .join('; ');
}

function serialize(nodes: HNode[]): string {
  let out = '';
  for (const n of nodes) {
    if (n.type === 'text') {
      out += escText(n.text);
      continue;
    }
    if (DROP_WITH_CONTENT.has(n.tag)) continue;
    if (!ALLOWED_TAGS.has(n.tag)) {
      out += serialize(n.children); // unwrap, keep the text
      continue;
    }
    if (n.tag === 'input' && (n.attrs.type || '').toLowerCase() !== 'checkbox') continue;

    let attrs = '';
    for (const [name, raw] of Object.entries(n.attrs)) {
      if (name === 'style') {
        const s = cleanStyle(raw);
        if (s) attrs += ` style="${escAttr(s)}"`;
      } else if (ALLOWED_ATTRS.has(name)) {
        attrs += raw === '' ? ` ${name}` : ` ${name}="${escAttr(raw)}"`;
      }
    }
    if (n.tag === 'input') attrs += ' disabled';

    out += VOID.has(n.tag)
      ? `<${n.tag}${attrs}>`
      : `<${n.tag}${attrs}>${serialize(n.children)}</${n.tag}>`;
  }
  return out;
}

export function sanitizeRichHtml(html: string | null | undefined): string {
  if (!html) return '';
  if (html.length > MAX_RICH_HTML_LENGTH) {
    throw new Error(`Rich text too long (${html.length} > ${MAX_RICH_HTML_LENGTH})`);
  }
  return serialize(parseHtml(html)).trim();
}
