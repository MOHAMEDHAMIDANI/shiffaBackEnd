import {
  ageInDays,
  choiceFlag,
  computeFormula,
  deltaExceeded,
  formulaDependencies,
  normalizeTestName,
  numericFlag,
  pickRange,
  specimenBarcode,
} from './lab-rules';
import { LAB_MASTER } from './seed/lab-master.data';

const hb = LAB_MASTER.tests.find((t) => t.code === 'HB')!.ranges as any[];
const ADULT = 30 * 365;

describe('lab rules', () => {
  it('picks the sex- and age-specific range', () => {
    expect(pickRange(hb, 'F', ADULT)).toMatchObject({ low: 12, high: 16 });
    expect(pickRange(hb, 'M', ADULT)).toMatchObject({ low: 13, high: 17 });
    expect(pickRange(hb, 'M', 5 * 365)).toMatchObject({ low: 11 });
  });

  it("a lab's own range wins over the master range", () => {
    const own = [...hb, { clinicId: 'lab-1', sex: 'F', low: 11.5, high: 15 }];
    expect(pickRange(own, 'F', ADULT, 'lab-1')).toMatchObject({ low: 11.5 });
    expect(pickRange(own, 'F', ADULT, 'lab-2')).toMatchObject({ low: 12 });
  });

  it('flags Hb 7 g/dL in an adult woman as low, 6.5 as critical', () => {
    const r = pickRange(hb, 'F', ADULT);
    expect(numericFlag(7.5, r)).toBe('L');
    expect(numericFlag(6.5, r)).toBe('LL');
    expect(numericFlag(14, r)).toBe('N');
    expect(numericFlag(21, r)).toBe('HH');
  });

  it('flags abnormal choices', () => {
    const choices = [{ value: 'Négatif' }, { value: 'Positif', abnormal: true }];
    expect(choiceFlag('Positif', choices)).toBe('A');
    expect(choiceFlag('Négatif', choices)).toBe('N');
  });

  it('delta check', () => {
    expect(deltaExceeded(9, 12, 20)).toBe(true); // -25 %
    expect(deltaExceeded(11, 12, 20)).toBe(false);
    expect(deltaExceeded(11, null, 20)).toBe(false);
    expect(deltaExceeded(11, 12, null)).toBe(false);
  });

  it('CKD-EPI 2021 from creatinine in mg/L', () => {
    // 50-year-old woman, creatinine 9 mg/L (0.9 mg/dL) → ~77 mL/min/1.73m²
    const v = computeFormula('CKD_EPI_2021', { values: { CREAT: 9 }, sex: 'F', ageYears: 50 })!;
    expect(v).toBeGreaterThan(74);
    expect(v).toBeLessThan(80);
    expect(computeFormula('CKD_EPI_2021', { values: { CREAT: 9 }, sex: 'F', ageYears: 12 })).toBeNull();
    expect(formulaDependencies('CKD_EPI_2021')).toEqual(['CREAT']);
  });

  it('Friedewald LDL, not computed when TG > 3.4 g/L', () => {
    expect(computeFormula('FRIEDEWALD', { values: { CT: 2.2, HDL: 0.5, TG: 1.5 }, sex: 'M', ageYears: 40 })).toBeCloseTo(1.4);
    expect(computeFormula('FRIEDEWALD', { values: { CT: 2.2, HDL: 0.5, TG: 4 }, sex: 'M', ageYears: 40 })).toBeNull();
  });

  it('barcode and helpers', () => {
    expect(specimenBarcode(new Date(2026, 10, 26), 7)).toBe('L2611260007');
    expect(normalizeTestName('Glycémie à jeun')).toBe('glycemie a jeun');
    expect(ageInDays('2026-01-01', new Date('2026-01-31'))).toBe(30);
  });

  it('every panel test exists in the master catalog', () => {
    const codes = new Set(LAB_MASTER.tests.map((t) => t.code));
    for (const p of LAB_MASTER.panels) for (const c of p.tests) expect(codes.has(c)).toBe(true);
  });
});

describe('westgard', () => {
  const { westgard, REJECTING_RULES } = require('./lab-rules');
  it('flags warnings and rejections', () => {
    expect(westgard(2.5, [])).toEqual(['1-2s']);
    expect(westgard(3.2, [])).toEqual(expect.arrayContaining(['1-2s', '1-3s']));
    expect(westgard(2.3, [2.1])).toContain('2-2s');
    expect(westgard(-2.4, [2.2])).toContain('R-4s');
    expect(westgard(1.2, [1.1, 1.5, 1.3])).toContain('4-1s');
    expect(westgard(0.3, [0.1, 0.2, 0.4, 0.5, 0.1, 0.2, 0.3, 0.6, 0.2])).toContain('10x');
    expect(westgard(0.5, [-0.2, 0.3])).toEqual([]);
    expect(REJECTING_RULES).not.toContain('1-2s');
  });
});
