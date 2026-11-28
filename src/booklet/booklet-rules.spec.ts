import {
  applicableScreenings,
  expectedDelivery,
  nextScreening,
  percentileOfZ,
  pregnancyWeeks,
  vaccinationPlan,
  valueAtZ,
  zScore,
} from './booklet-rules';

const doses = [
  { id: 'd0', code: 'BIRTH_BCG', vaccineId: 'bcg', label: 'Naissance', ageDays: 0, ageMaxDays: 365, sex: null, context: 'CHILD', repeatEveryDays: null },
  { id: 'd1', code: 'M2_PENTA', vaccineId: 'penta', label: '2 mois', ageDays: 61, ageMaxDays: null, sex: null, context: 'CHILD', repeatEveryDays: null },
  { id: 'd2', code: 'M4_PENTA', vaccineId: 'penta', label: '4 mois', ageDays: 122, ageMaxDays: null, sex: null, context: 'CHILD', repeatEveryDays: null },
  { id: 'd3', code: 'ADULT_DT', vaccineId: 'dt', label: '10 ans', ageDays: 10227, ageMaxDays: null, sex: null, context: 'ADULT', repeatEveryDays: 3653 },
];

describe('booklet rules', () => {
  it('a 4-month-old with only BCG has the 2-month dose overdue and the 4-month dose due', () => {
    const plan = vaccinationPlan('2026-07-20', 'F', doses as any, [
      { id: 'g1', vaccineId: 'bcg', scheduleDoseId: null, administeredOn: '2026-07-21', verified: true },
    ], new Date('2026-11-23'));
    const byCode = Object.fromEntries(plan.map((p) => [p.code, p]));
    expect(byCode.BIRTH_BCG.status).toBe('DONE');
    expect(byCode.BIRTH_BCG.verified).toBe(true);
    expect(byCode.M2_PENTA.status).toBe('OVERDUE');
    expect(byCode.M4_PENTA.status).toBe('DUE');
  });

  it('doses of the same vaccine are matched in date order', () => {
    const plan = vaccinationPlan('2026-01-01', 'M', doses as any, [
      { id: 'a', vaccineId: 'penta', scheduleDoseId: null, administeredOn: '2026-05-05', verified: false },
      { id: 'b', vaccineId: 'penta', scheduleDoseId: null, administeredOn: '2026-03-03', verified: false },
    ], new Date('2026-11-23'));
    expect(plan.find((p) => p.code === 'M2_PENTA')?.givenOn).toBe('2026-03-03');
    expect(plan.find((p) => p.code === 'M4_PENTA')?.givenOn).toBe('2026-05-05');
    expect(plan.find((p) => p.code === 'BIRTH_BCG')?.status).toBe('OVERDUE');
    // Past the age limit (BCG before 1 year): catch-up to discuss.
    const older = vaccinationPlan('2025-01-01', 'M', doses as any, [], new Date('2026-11-23'));
    expect(older.find((p) => p.code === 'BIRTH_BCG')?.status).toBe('MISSED');
  });

  it('repeating adult dose is due 10 years after the last one', () => {
    const plan = vaccinationPlan('1980-01-01', 'M', doses as any, [
      { id: 'x', vaccineId: 'dt', scheduleDoseId: null, administeredOn: '2020-06-01', verified: false },
    ], new Date('2026-11-23'));
    const dt = plan.find((p) => p.code === 'ADULT_DT')!;
    expect(dt.dueOn).toBe('2030-06-02'); // 3653 days (leap years included)
    expect(dt.status).toBe('UPCOMING');
  });

  it('no birth date, no plan', () => {
    expect(vaccinationPlan(null, null, doses as any, [])).toEqual([]);
  });

  it('LMS z-score and its inverse', () => {
    const lms = { l: 0.3487, m: 3.3464, s: 0.14602 }; // WHO boys weight-for-age at birth
    expect(zScore(3.3464, lms)).toBeCloseTo(0, 5);
    const z = zScore(4.2, lms);
    expect(valueAtZ(z, lms)).toBeCloseTo(4.2, 4);
    expect(percentileOfZ(0)).toBeCloseTo(50, 1);
    expect(percentileOfZ(1.881)).toBeCloseTo(97, 0);
  });

  it('screenings by age, sex and condition', () => {
    const rules = [
      { id: '1', code: 'MAMMO', sex: 'F' as const, ageMinYears: 40, ageMaxYears: 74, intervalMonths: 24, conditionCodes: [] },
      { id: '2', code: 'HBA1C', sex: null, ageMinYears: 0, ageMaxYears: null, intervalMonths: 3, conditionCodes: ['E11'] },
    ];
    const today = new Date('2026-11-23');
    expect(applicableScreenings(rules, '1980-01-01', 'F', [], today).map((r) => r.code)).toEqual(['MAMMO']);
    expect(applicableScreenings(rules, '1980-01-01', 'M', ['E11'], today).map((r) => r.code)).toEqual(['HBA1C']);
    expect(nextScreening(null, 24, today).status).toBe('DUE');
    expect(nextScreening('2026-10-01', 3, today).status).toBe('OK');
  });

  it('pregnancy dates', () => {
    expect(expectedDelivery('2026-03-01')).toBe('2026-12-06');
    expect(pregnancyWeeks('2026-03-01', new Date('2026-05-10'))).toEqual({ weeks: 10, days: 0, trimester: 1 });
  });
});
