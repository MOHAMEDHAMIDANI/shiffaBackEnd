import { checkPayments, saleLine, saleTotals, splitByQty } from './sales-math';

describe('sales math', () => {
  it('line with discount, VAT extracted from a TTC price', () => {
    expect(saleLine({ qty: 2, unitPrice: 119, discountRate: 0, tvaRate: 19 })).toEqual({
      grossCents: 23800,
      discountCents: 0,
      totalCents: 23800,
      tvaCents: 3800,
    });
    expect(saleLine({ qty: 3, unitPrice: 100, discountRate: 10 }).totalCents).toBe(27000);
  });

  it('totals are exact in centimes', () => {
    expect(saleTotals([{ qty: 3, unitPrice: 0.1 }, { qty: 1, unitPrice: 0.2 }]).total).toBe(0.5);
  });

  it('splits a line total across lots without losing a centime', () => {
    expect(splitByQty(1000, [1, 2])).toEqual([333, 667]);
    expect(splitByQty(1000, [3])).toEqual([1000]);
    expect(splitByQty(999, [1, 1, 1]).reduce((a, b) => a + b)).toBe(999);
  });

  describe('checkPayments', () => {
    it('cash with change', () => {
      expect(checkPayments(23800, [{ method: 'CASH', amount: 238, tendered: 500 }])).toEqual({ ok: true, changeCents: 26200 });
    });
    it('split cash + card', () => {
      expect(checkPayments(10000, [{ method: 'CASH', amount: 40 }, { method: 'CARD', amount: 60 }])).toEqual({ ok: true, changeCents: 0 });
    });
    it('rejects under / over payment and low tender', () => {
      expect(checkPayments(10000, [{ method: 'CARD', amount: 90 }])).toEqual({ ok: false, reason: 'UNDERPAID' });
      expect(checkPayments(10000, [{ method: 'CARD', amount: 110 }])).toEqual({ ok: false, reason: 'OVERPAID' });
      expect(checkPayments(10000, [{ method: 'CASH', amount: 100, tendered: 50 }])).toEqual({ ok: false, reason: 'TENDERED_TOO_LOW' });
    });
  });
});
