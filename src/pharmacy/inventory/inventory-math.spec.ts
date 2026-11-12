import { appendCountHistory, lineValue, lineVariance, needsRecount } from './inventory-math';

describe('inventory math', () => {
  it('computes variance against the snapshot', () => {
    expect(lineVariance(10, 0, 8)).toBe(-2);
    expect(lineVariance(10, 0, 12)).toBe(2);
  });

  it('accounts for sales made during an ALLOW_SALES count', () => {
    // 10 at snapshot, 3 sold since, 7 on the shelf → no variance
    expect(lineVariance(10, -3, 7)).toBe(0);
    expect(lineVariance(10, -3, 6)).toBe(-1);
  });

  it('handles uncounted lines by policy', () => {
    expect(lineVariance(10, 0, null, 'KEEP')).toBe(0);
    expect(lineVariance(10, -2, null, 'ZERO')).toBe(-8);
  });

  it('flags recounts and values lines', () => {
    expect(needsRecount(-5, 5)).toBe(true);
    expect(needsRecount(4, 5)).toBe(false);
    expect(needsRecount(100, 0)).toBe(false);
    expect(lineValue(-3, 12.345)).toBe(-37.05);
  });

  it('keeps a history of recounts', () => {
    const at = new Date(2026, 10, 11, 9, 5);
    expect(appendCountHistory(null, null, 5, 'A', at)).toBeNull();
    expect(appendCountHistory(null, 5, 6, 'B', at)).toBe('09:05 B: 5 → 6');
    expect(appendCountHistory('x', 6, 6, 'B', at)).toBe('x');
  });
});
