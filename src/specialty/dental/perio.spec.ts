import { normalizePerio, perioSummary } from './perio';

const tooth = (b: (number | null)[], l: (number | null)[] = [2, 2, 2]) => ({ buccal: b, lingual: l });

describe('periodontal chart', () => {
  it('accepts a chart and fills defaults', () => {
    const d = normalizePerio({ pocketDepths: { 16: tooth([5, 3, 6]), 11: tooth([2, 1, 2]) }, furcation: { 16: 2 }, mobility: { 11: 1 } });
    expect(d.pocketDepths['16'].buccal).toEqual([5, 3, 6]);
    expect(d.furcation).toEqual({ '16': 2 });
    expect(d.recession).toEqual({});
  });

  it('refuses malformed values', () => {
    expect(() => normalizePerio({ pocketDepths: {} })).toThrow();
    expect(() => normalizePerio({ pocketDepths: { 19: tooth([1, 1, 1]) } })).toThrow(/unknown tooth/);
    expect(() => normalizePerio({ pocketDepths: { 11: tooth([1, 1]) } })).toThrow(/3 sites/);
    expect(() => normalizePerio({ pocketDepths: { 11: tooth([1, 16, 1]) } })).toThrow(/0..15/);
    expect(() => normalizePerio({ pocketDepths: { 11: tooth([1, 2.5, 1]) } })).toThrow();
    expect(() => normalizePerio({ pocketDepths: { 11: { ...tooth([1, 1, 1]), palatal: [1, 1, 1] } } })).toThrow(/unknown face/);
    // furcation only on multi-rooted teeth, mobility only on charted teeth
    expect(() => normalizePerio({ pocketDepths: { 11: tooth([1, 1, 1]) }, furcation: { 11: 1 } })).toThrow(/no furcation/);
    expect(() => normalizePerio({ pocketDepths: { 11: tooth([1, 1, 1]) }, mobility: { 21: 1 } })).toThrow(/not charted/);
    expect(() => normalizePerio({ pocketDepths: { 11: tooth([1, 1, 1]) }, bleedingOnProbing: { 11: { buccal: [1, 0, 0] } } })).toThrow();
  });

  it('summarises depth, bleeding and attachment loss', () => {
    const d = normalizePerio({
      pocketDepths: { 16: tooth([6, 3, 5], [4, 3, 3]), 11: tooth([2, 1, 2], [2, 2, 2]) },
      recession: { 16: tooth([1, 2, 0], [0, 0, 0]) },
      bleedingOnProbing: { 16: { buccal: [true, false, true], lingual: [false, false, false] }, 11: { buccal: [false, false, false], lingual: [false, false, false] } },
    });
    const s = perioSummary(d);
    expect(s.sites).toBe(12);
    expect(s.meanPd).toBe(2.9); // 35 / 12
    expect(s.pct4).toBe(25); // 6, 5, 4
    expect(s.pct6).toBe(8);
    expect(s.bopPct).toBe(17); // 2 bleeding sites / 12 probed
    expect(s.maxCal).toBe(7); // 6 + 1 (mesial)
    expect(s.stageHint).toBe('III');
  });

  it('gives no stage without a pocket of 4 mm', () => {
    const s = perioSummary(normalizePerio({ pocketDepths: { 11: tooth([3, 3, 3], [3, 3, 3]) } }));
    expect(s.stageHint).toBe('none');
    expect(s.bopPct).toBeNull();
  });
});
