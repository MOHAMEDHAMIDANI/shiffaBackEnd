import { abcClassify, deltaPct, previousPeriod, resolvePeriod } from './analytics-math';

describe('analytics math', () => {
  it('defaults to the current month', () => {
    expect(resolvePeriod(undefined, undefined, new Date(2026, 10, 11))).toEqual({ from: '2026-11-01', to: '2026-11-11' });
    expect(resolvePeriod('2026-11-10', '2026-11-01')).toEqual({ from: '2026-11-01', to: '2026-11-10' });
  });

  it('computes the previous period of equal length', () => {
    expect(previousPeriod({ from: '2026-11-01', to: '2026-11-10' })).toEqual({ from: '2026-10-22', to: '2026-10-31' });
    expect(previousPeriod({ from: '2026-03-01', to: '2026-03-01' })).toEqual({ from: '2026-02-28', to: '2026-02-28' });
  });

  it('computes deltas', () => {
    expect(deltaPct(120, 100)).toBe(20);
    expect(deltaPct(50, 200)).toBe(-75);
    expect(deltaPct(10, 0)).toBeNull();
  });

  it('classifies ABC (80 / 15 / 5)', () => {
    const res = abcClassify([
      { id: 'c', revenue: 5 },
      { id: 'a', revenue: 70 },
      { id: 'b2', revenue: 10 },
      { id: 'a2', revenue: 10 },
      { id: 'b', revenue: 5 },
    ]);
    expect(res.map((r) => `${r.id}:${r.abc}`)).toEqual(['a:A', 'b2:A', 'a2:B', 'c:B', 'b:C']);
    expect(res[res.length - 1]!.cumulativePct).toBe(100);
  });
});
