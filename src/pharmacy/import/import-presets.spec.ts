import { boostedScore } from './file-import.service';
import { normalizeHeader, parseBool, parseDate, parseFamily, parseNumber, suggestMapping } from './import-presets';

describe('import presets', () => {
  it('normalizes French headers', () => {
    expect(normalizeHeader('Date de péremption')).toBe('date de peremption');
    expect(normalizeHeader('N° Lot')).toBe('n lot');
    expect(normalizeHeader('Qté')).toBe('qte');
  });

  it('suggests a mapping for a typical stock export', () => {
    const m = suggestMapping('STOCK_LOTS', ['Code', 'Désignation', 'N° Lot', 'Date Péremption', 'Qté', 'PPA', 'Prix Achat']);
    expect(m).toEqual({
      code: 'Code',
      name: 'Désignation',
      batch: 'N° Lot',
      expiry: 'Date Péremption',
      quantity: 'Qté',
      ppa: 'PPA',
      purchasePrice: 'Prix Achat',
    });
  });

  it('parses numbers in French and English formats', () => {
    expect(parseNumber('1 234,50')).toBe(1234.5);
    expect(parseNumber('1.234,50')).toBe(1234.5);
    expect(parseNumber('1,234.50')).toBe(1234.5);
    expect(parseNumber('250 DA')).toBe(250);
    expect(parseNumber(42)).toBe(42);
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
  });

  it('parses the usual date formats', () => {
    expect(parseDate('31/01/2027')).toBe('2027-01-31');
    expect(parseDate('2027-01-31')).toBe('2027-01-31');
    expect(parseDate('01/2027')).toBe('2027-01-31');
    expect(parseDate('02/28')).toBe('2028-02-29');
    expect(parseDate('5-3-27')).toBe('2027-03-05');
    expect(parseDate(46418)).toBe('2027-01-31'); // Excel serial
    expect(parseDate('31/02/2027')).toBeNull();
    expect(parseDate('n/a')).toBeNull();
  });

  it('parses booleans and families', () => {
    expect(parseBool('Oui')).toBe(true);
    expect(parseBool('non')).toBe(false);
    expect(parseBool('?')).toBeNull();
    expect(parseFamily('Parapharmacie')).toBe('PARAPHARMACIE');
    expect(parseFamily('Médicaments')).toBe('MEDICAMENT');
    expect(parseFamily('Lait infantile')).toBe('LAIT_BEBE');
  });
});


describe('catalog match boosting', () => {
  it('same brand and strength → confident', () => {
    expect(boostedScore(0.4, 'DOLIPRANE', 'DOLIPRANE', 'DOLIPRANE 1000 mg cp B/8', 'DOLIPRANE 1000MG COMPRIME')).toBe(0.9);
  });
  it('same brand, different strength → not auto-matched', () => {
    expect(boostedScore(0.8, 'DOLIPRANE', 'DOLIPRANE', 'DOLIPRANE 500 mg', 'DOLIPRANE 1000MG COMPRIME')).toBeLessThan(0.85);
  });
  it('same brand without strength → review', () => {
    expect(boostedScore(0.3, 'SMECTA', 'SMECTA', 'SMECTA sachets', 'SMECTA PDRE')).toBe(0.6);
  });
});
