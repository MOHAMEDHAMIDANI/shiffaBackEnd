import { documentTotals, effectiveUnitCost, lineTotals, suggestedQuantity } from './purchasing-math';

describe('purchasing math', () => {
  it('line totals with discount and TVA', () => {
    expect(lineTotals({ qty: 10, unitPriceHT: 100, discountRate: 5, tvaRate: 19 })).toEqual({
      htCents: 95000,
      discountCents: 5000,
      tvaCents: 18050,
      ttcCents: 113050,
    });
  });

  it('document totals sum lines exactly', () => {
    expect(
      documentTotals([
        { qty: 3, unitPriceHT: 0.1 },
        { qty: 3, unitPriceHT: 0.2 },
      ]),
    ).toEqual({ totalHT: 0.9, totalTVA: 0, discountTotal: 0, totalTTC: 0.9 });
  });

  it('free units (UG) lower the effective unit cost', () => {
    // 10 bought at 110 DA + 1 free → 1100 / 11 = 100
    expect(effectiveUnitCost({ qty: 10, unitPriceHT: 110, qtyFree: 1 })).toBe(100);
    expect(effectiveUnitCost({ qty: 0, unitPriceHT: 110, qtyFree: 0 })).toBe(0);
  });

  describe('suggestedQuantity', () => {
    const base = { stock: 2, minStock: 5, maxStock: 20, reorderQty: null, avgDaily: 0, coverDays: 30, onOrder: 0 };
    it('refills to max when below minimum', () => {
      expect(suggestedQuantity(base)).toBe(18);
    });
    it('covers sales velocity', () => {
      expect(suggestedQuantity({ ...base, stock: 10, maxStock: null, avgDaily: 1 })).toBe(20);
    });
    it('subtracts what is already on order', () => {
      expect(suggestedQuantity({ ...base, onOrder: 10 })).toBe(8);
    });
    it('nothing when well stocked', () => {
      expect(suggestedQuantity({ ...base, stock: 15 })).toBe(0);
    });
    it('at least back above the minimum', () => {
      expect(suggestedQuantity({ ...base, maxStock: null })).toBe(4);
    });
  });
});
