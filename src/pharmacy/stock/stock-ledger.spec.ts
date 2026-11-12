import { computeStockStatus, planFefo } from './stock-ledger.service';
import { ProductStatus, ProductStockStatus } from '../products/entity/pharmacy-product.entity';

describe('planFefo', () => {
  // Lots arrive already sorted by expiry (SQL ORDER BY expiry_date NULLS LAST)
  const lots = [
    { id: 'a', quantity: 3, reservedQty: 0 }, // expires first
    { id: 'b', quantity: 5, reservedQty: 2 }, // 3 available
    { id: 'c', quantity: 10, reservedQty: 0 },
  ];

  it('takes from the earliest-expiring lot first', () => {
    expect(planFefo(lots, 2).map((p) => [p.lot.id, p.qty])).toEqual([['a', 2]]);
  });

  it('spans lots and respects reservations', () => {
    expect(planFefo(lots, 7).map((p) => [p.lot.id, p.qty])).toEqual([
      ['a', 3],
      ['b', 3],
      ['c', 1],
    ]);
  });

  it('returns what is available when stock is insufficient (caller decides)', () => {
    const picks = planFefo(lots, 50);
    expect(picks.reduce((s, p) => s + p.qty, 0)).toBe(16);
  });

  it('skips empty or fully reserved lots', () => {
    const picks = planFefo(
      [
        { id: 'x', quantity: 0, reservedQty: 0 },
        { id: 'y', quantity: 4, reservedQty: 4 },
        { id: 'z', quantity: 2, reservedQty: 0 },
      ],
      1,
    );
    expect(picks.map((p) => p.lot.id)).toEqual(['z']);
  });
});

describe('computeStockStatus', () => {
  const p = (totalQuantity: number, minStock = 5, status = ProductStatus.ACTIVE) => ({ totalQuantity, minStock, status });

  it('IN_STOCK above the minimum', () => {
    expect(computeStockStatus(p(10), 0)).toBe(ProductStockStatus.IN_STOCK);
  });
  it('LOW_STOCK at or below the minimum', () => {
    expect(computeStockStatus(p(5), 0)).toBe(ProductStockStatus.LOW_STOCK);
  });
  it('OUT_OF_STOCK at zero', () => {
    expect(computeStockStatus(p(0), 0)).toBe(ProductStockStatus.OUT_OF_STOCK);
  });
  it('EXPIRED when the only remaining units are expired', () => {
    expect(computeStockStatus(p(0), 12)).toBe(ProductStockStatus.EXPIRED);
  });
  it('DISCONTINUED wins', () => {
    expect(computeStockStatus(p(50, 5, ProductStatus.DISCONTINUED), 0)).toBe(ProductStockStatus.DISCONTINUED);
  });
});
