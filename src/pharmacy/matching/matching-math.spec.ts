import { evaluatePharmacy, haversineKm, isOpenAt, itemAvailability, nameStem, suggestPairs, type CandidateProduct, type MatchItem } from './matching-math';

const item = (o: Partial<MatchItem> & { key: string }): MatchItem => ({
  medicationId: null,
  dci: null,
  name: o.key,
  qty: 1,
  genericAllowed: true,
  ...o,
});
const product = (o: Partial<CandidateProduct>): CandidateProduct => ({
  productId: 'p',
  medicationId: null,
  name: 'X',
  dci: null,
  available: 10,
  salePrice: 100,
  ...o,
});

describe('matching-math', () => {
  it('prefers the exact catalogue medication', () => {
    const r = itemAvailability(item({ key: 'a', medicationId: 'm1', dci: 'paracetamol' }), [
      product({ productId: 'gen', dci: 'Paracétamol', available: 50 }),
      product({ productId: 'exact', medicationId: 'm1', available: 5 }),
    ]);
    expect(r).toMatchObject({ covered: true, kind: 'EXACT', productId: 'exact' });
  });

  it('falls back to a generic by DCI only when allowed', () => {
    const products = [product({ productId: 'gen', dci: 'amoxicilline', available: 20 })];
    expect(itemAvailability(item({ key: 'a', medicationId: 'm1', dci: 'Amoxicilline' }), products)).toMatchObject({ covered: true, kind: 'GENERIC' });
    expect(itemAvailability(item({ key: 'a', medicationId: 'm1', dci: 'Amoxicilline', genericAllowed: false }), products).covered).toBe(false);
  });

  it('matches free text by name stem and reports partial stock', () => {
    expect(nameStem('Doliprane 1000 mg cp')).toBe('doliprane');
    const r = itemAvailability(item({ key: 'Doliprane 500', qty: 4 }), [product({ name: 'DOLIPRANE 1000MG', available: 2 })]);
    expect(r).toMatchObject({ covered: false, kind: 'NAME', available: 2 });
  });

  it('evaluates coverage and an estimated total in centimes-safe math', () => {
    const items = [item({ key: 'a', medicationId: 'm1', qty: 2 }), item({ key: 'b', medicationId: 'm2' })];
    const ev = evaluatePharmacy(items, [product({ medicationId: 'm1', salePrice: 0.1 }), product({ medicationId: 'm3' })]);
    expect(ev.covered).toEqual(['a']);
    expect(ev.missing).toEqual(['b']);
    expect(ev.estimatedTotal).toBe(0.2);
  });

  it('suggests the shortest pair that covers everything', () => {
    const keys = ['a', 'b', 'c'];
    const pairs = suggestPairs(keys, [
      { id: 'A', lat: 36.75, lng: 3.05, distanceKm: 1, covered: ['a', 'b'], estimatedTotal: null },
      { id: 'B', lat: 36.76, lng: 3.06, distanceKm: 2, covered: ['c'], estimatedTotal: null },
      { id: 'C', lat: 36.9, lng: 3.3, distanceKm: 20, covered: ['c', 'a'], estimatedTotal: null },
      { id: 'D', lat: 36.75, lng: 3.05, distanceKm: 0.5, covered: ['a'], estimatedTotal: null },
    ]);
    expect(pairs[0]!.pharmacyIds).toEqual(['A', 'B']);
    expect(pairs[0]!.assignment).toEqual({ a: 'A', b: 'A', c: 'B' });
    expect(pairs.every((p) => keys.every((k) => p.assignment[k]))).toBe(true);
  });

  it('computes distances and opening hours', () => {
    expect(Math.round(haversineKm({ lat: 36.7538, lng: 3.0588 }, { lat: 35.6971, lng: -0.6308 }))).toBe(351);
    const tue10 = new Date(2026, 10, 10, 10, 0);
    expect(isOpenAt({ openingTime: '08:00:00', closingTime: '17:00:00' }, tue10)).toBe(true);
    expect(isOpenAt({ openingTime: '20:00', closingTime: '08:00' }, tue10)).toBe(false);
    expect(isOpenAt({ openingTime: '08:00', closingTime: '17:00', openDays: ['lundi', 'mercredi'] }, tue10)).toBe(false);
    expect(isOpenAt({}, tue10)).toBeNull();
  });
});
