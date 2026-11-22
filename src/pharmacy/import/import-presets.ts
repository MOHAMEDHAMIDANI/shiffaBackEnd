/**
 * Column presets & value parsers for the import wizard (plan step 17).
 *
 * Headers are matched after normalisation (lower-case, accents and
 * punctuation removed). The XPERTPHARM aliases cover the usual French export
 * headers; they must be confirmed against real XpertPharm V5 export files.
 */

export type ImportType = 'PRODUCTS' | 'STOCK_LOTS' | 'SUPPLIERS' | 'CUSTOMERS';

export interface TargetField {
  key: string;
  required?: boolean;
  aliases: string[];
}

export const IMPORT_FIELDS: Record<ImportType, TargetField[]> = {
  PRODUCTS: [
    { key: 'code', aliases: ['code', 'code produit', 'ref', 'reference', 'code article', 'id'] },
    { key: 'name', required: true, aliases: ['designation', 'libelle', 'nom', 'produit', 'nom commercial', 'name', 'article'] },
    { key: 'dci', aliases: ['dci', 'molecule', 'denomination commune', 'inn', 'generique'] },
    { key: 'dosage', aliases: ['dosage', 'dose', 'strength'] },
    { key: 'form', aliases: ['forme', 'forme galenique', 'form'] },
    { key: 'barcode', aliases: ['code barre', 'code barres', 'codebarre', 'ean', 'gtin', 'ean13', 'barcode'] },
    { key: 'family', aliases: ['famille', 'categorie', 'category', 'family', 'type'] },
    { key: 'laboratory', aliases: ['laboratoire', 'labo', 'fabricant', 'manufacturer'] },
    { key: 'purchasePrice', aliases: ['prix achat', 'pa', 'prix achat ht', 'pau', 'cout', 'purchase price'] },
    { key: 'ppa', aliases: ['ppa', 'prix public', 'prix public algerien'] },
    { key: 'shp', aliases: ['shp', 'honoraire', 'supplement honoraire'] },
    { key: 'salePrice', aliases: ['prix vente', 'pv', 'prix de vente', 'pvp', 'sale price', 'prix'] },
    { key: 'tva', aliases: ['tva', 'taux tva', 'vat'] },
    { key: 'tarifReference', aliases: ['tarif reference', 'tr', 'tarif de reference', 'prix reference'] },
    { key: 'chifa', aliases: ['chifa', 'remboursable', 'rembourse', 'cnas'] },
    { key: 'minStock', aliases: ['stock min', 'stock minimum', 'seuil', 'min', 'minimum'] },
    { key: 'maxStock', aliases: ['stock max', 'stock maximum', 'max', 'maximum'] },
    { key: 'shelf', aliases: ['rayon', 'emplacement', 'etagere', 'shelf', 'location'] },
  ],
  STOCK_LOTS: [
    { key: 'code', aliases: ['code', 'code produit', 'ref', 'reference', 'code article'] },
    { key: 'barcode', aliases: ['code barre', 'code barres', 'codebarre', 'ean', 'gtin', 'barcode'] },
    { key: 'name', aliases: ['designation', 'libelle', 'nom', 'produit', 'nom commercial', 'name', 'article'] },
    { key: 'batch', aliases: ['lot', 'n lot', 'numero lot', 'num lot', 'batch', 'n de lot'] },
    { key: 'expiry', aliases: ['peremption', 'date peremption', 'date de peremption', 'dlu', 'exp', 'expiry', 'expiration', 'date exp'] },
    { key: 'quantity', required: true, aliases: ['qte', 'quantite', 'stock', 'qty', 'quantity', 'qte stock', 'stock actuel'] },
    { key: 'purchasePrice', aliases: ['prix achat', 'pa', 'prix achat ht', 'cout', 'cout unitaire', 'purchase price'] },
    { key: 'ppa', aliases: ['ppa', 'prix public'] },
  ],
  SUPPLIERS: [
    { key: 'code', aliases: ['code', 'code fournisseur', 'ref', 'reference'] },
    { key: 'name', required: true, aliases: ['fournisseur', 'nom', 'raison sociale', 'designation', 'name', 'supplier'] },
    { key: 'contactName', aliases: ['contact', 'interlocuteur', 'responsable'] },
    { key: 'phone', aliases: ['telephone', 'tel', 'phone', 'mobile', 'portable'] },
    { key: 'email', aliases: ['email', 'e mail', 'mail', 'courriel'] },
    { key: 'address', aliases: ['adresse', 'address'] },
    { key: 'wilaya', aliases: ['wilaya', 'ville', 'city'] },
    { key: 'nif', aliases: ['nif', 'n identification fiscale', 'identifiant fiscal'] },
    { key: 'rc', aliases: ['rc', 'registre commerce', 'registre de commerce', 'n rc'] },
    { key: 'nis', aliases: ['nis'] },
    { key: 'art', aliases: ['art', 'article imposition', 'ai'] },
    { key: 'balance', aliases: ['solde', 'solde du', 'dette', 'balance', 'reste a payer'] },
  ],
  /** Customer accounts with their credit (plan step 13 / 17) */
  CUSTOMERS: [
    { key: 'code', aliases: ['code', 'code client', 'ref', 'reference', 'n client'] },
    { key: 'name', required: true, aliases: ['client', 'nom', 'nom client', 'nom et prenom', 'raison sociale', 'name', 'customer'] },
    { key: 'phone', aliases: ['telephone', 'tel', 'phone', 'mobile', 'portable'] },
    { key: 'address', aliases: ['adresse', 'address'] },
    { key: 'nationalId', aliases: ['nin', 'cni', 'piece identite', 'n identite', 'carte identite', 'national id'] },
    { key: 'creditLimit', aliases: ['plafond', 'plafond credit', 'limite', 'limite credit', 'credit limit'] },
    { key: 'balance', aliases: ['solde', 'solde du', 'dette', 'credit', 'balance', 'reste a payer', 'encours'] },
  ],
};

export function normalizeHeader(h: unknown): string {
  return String(h ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[°º#.]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Suggests { targetKey: sourceHeader } from the file headers. */
export function suggestMapping(type: ImportType, headers: string[]): Record<string, string> {
  const normalized = headers.map((h) => ({ raw: h, n: normalizeHeader(h) }));
  const mapping: Record<string, string> = {};
  const used = new Set<string>();
  for (const field of IMPORT_FIELDS[type]) {
    const aliases = field.aliases.map(normalizeHeader);
    const exact = normalized.find((h) => !used.has(h.raw) && aliases.includes(h.n));
    const partial = exact ?? normalized.find((h) => !used.has(h.raw) && aliases.some((a) => a.length > 3 && h.n.includes(a)));
    if (partial) {
      mapping[field.key] = partial.raw;
      used.add(partial.raw);
    }
  }
  return mapping;
}

/** "1 234,50", "1.234,50", "1234.5", 1234.5 → 1234.5 (null when empty/invalid). */
export function parseNumber(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v).trim().replace(/\s| | /g, '').replace(/(DA|DZD|%)$/i, '');
  if (!s) return null;
  if (s.includes(',') && s.includes('.')) {
    // the last separator is the decimal one
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Dates as found in pharmacy exports → YYYY-MM-DD.
 * Supports dd/mm/yyyy, dd-mm-yy, mm/yyyy (→ last day of month), yyyy-mm-dd,
 * Excel serial numbers and JS Date objects.
 */
export function parseDate(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date && !isNaN(v.getTime())) return iso(v.getFullYear(), v.getMonth() + 1, v.getDate());
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return valid(+m[1]!, +m[2]!, +m[3]!);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) return valid(year(+m[3]!), +m[2]!, +m[1]!);
  m = s.match(/^(\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    const y = year(+m[2]!);
    const mo = +m[1]!;
    if (mo < 1 || mo > 12) return null;
    return iso(y, mo, new Date(Date.UTC(y, mo, 0)).getUTCDate());
  }
  return null;
}

export function parseBool(v: unknown): boolean | null {
  if (v === null || v === undefined || v === '') return null;
  const s = normalizeHeader(v);
  if (['1', 'oui', 'o', 'yes', 'y', 'true', 'vrai', 'x'].includes(s)) return true;
  if (['0', 'non', 'n', 'no', 'false', 'faux'].includes(s)) return false;
  return null;
}

/** Maps free-text family labels from other software to our families. */
export function parseFamily(v: unknown): string | null {
  const s = normalizeHeader(v);
  if (!s) return null;
  if (/para/.test(s)) return 'PARAPHARMACIE';
  if (/dispositif|materiel|accessoire/.test(s)) return 'DISPOSITIF_MEDICAL';
  if (/cosm|beaut|hygien/.test(s)) return 'COSMETIQUE';
  if (/ortho/.test(s)) return 'ORTHOPEDIE';
  if (/lait|bebe|infant/.test(s)) return 'LAIT_BEBE';
  if (/medic|specialit|generique|princeps/.test(s)) return 'MEDICAMENT';
  return 'AUTRE';
}

function year(y: number) {
  return y < 100 ? 2000 + y : y;
}
function valid(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return iso(y, m, d);
}
function iso(y: number, m: number, d: number) {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
