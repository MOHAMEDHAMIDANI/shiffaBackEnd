import { agingBucket, chifaLineSplit, chifaRate, chifaTotals, claimStatusFromLines, type ChifaLineInput, type ChifaPolicy } from './chifa-math';

const policy = (o: Partial<ChifaPolicy> = {}): ChifaPolicy => ({ defaultRate: 80, isChronic: false, shpReimbursed: true, ...o });
const line = (o: Partial<ChifaLineInput> = {}): ChifaLineInput => {
  const base = { qty: 1, unitPrice: 250, isReimbursable: true, tarifReference: null, ppa: 230, shp: 20, productRate: null, ...o };
  return { lineTotalCents: Math.round(base.qty * base.unitPrice * 100), ...base } as ChifaLineInput;
};

describe('chifa split', () => {
  it('80%: insurer pays 80% of PPA + SHP', () => {
    // base = 230 + 20 = 250 → payer 200, patient 50
    expect(chifaLineSplit(line({ qty: 2 }), policy())).toEqual({ payerCents: 40000, patientCents: 10000, baseCents: 25000, rate: 80 });
  });

  it('100% for a chronic patient, unless the line is not for the chronic condition', () => {
    expect(chifaLineSplit(line(), policy({ isChronic: true })).payerCents).toBe(25000);
    expect(chifaLineSplit(line({ chronic: false }), policy({ isChronic: true })).payerCents).toBe(20000);
  });

  it('price above the reference tariff: the difference is for the patient', () => {
    // TR 180 + SHP 20 = 200 base; 100% → payer 200, patient 50
    const s = chifaLineSplit(line({ tarifReference: 180 }), policy({ defaultRate: 100 }));
    expect(s).toMatchObject({ payerCents: 20000, patientCents: 5000, baseCents: 20000 });
  });

  it('non-reimbursable products are fully paid by the patient', () => {
    expect(chifaLineSplit(line({ isReimbursable: false }), policy())).toEqual({ payerCents: 0, patientCents: 25000, baseCents: 0, rate: 0 });
  });

  it('SHP not covered by the agreement', () => {
    // base 230 × 80% = 184
    expect(chifaLineSplit(line(), policy({ shpReimbursed: false })).payerCents).toBe(18400);
  });

  it('product rate caps the insurance rate; payer never exceeds the discounted line', () => {
    expect(chifaRate(policy({ defaultRate: 100 }), 80, false)).toBe(80);
    const discounted = { ...line(), lineTotalCents: 10000 };
    expect(chifaLineSplit(discounted, policy({ defaultRate: 100 }))).toMatchObject({ payerCents: 10000, patientCents: 0 });
  });

  it('totals and aging', () => {
    expect(chifaTotals([{ payerCents: 101, patientCents: 50, baseCents: 0, rate: 80 }, { payerCents: 200, patientCents: 0, baseCents: 0, rate: 100 }])).toEqual({ payerTotal: 3.01, patientTotal: 0.5 });
    const now = new Date('2026-11-11T12:00:00Z');
    expect(agingBucket('2026-11-01', now)).toBe('0_30');
    expect(agingBucket('2026-09-20', now)).toBe('30_60');
    expect(agingBucket('2026-06-01', now)).toBe('90_plus');
  });

  it('claim status from lines', () => {
    expect(claimStatusFromLines([{ status: 'PENDING', amountClaimed: 10, amountPaid: 0 }])).toBe('SUBMITTED');
    expect(claimStatusFromLines([{ status: 'PAID', amountClaimed: 10, amountPaid: 10 }])).toBe('PAID');
    expect(claimStatusFromLines([{ status: 'PAID', amountClaimed: 10, amountPaid: 10 }, { status: 'REJECTED', amountClaimed: 5, amountPaid: 0 }])).toBe('PARTIALLY_PAID');
    expect(claimStatusFromLines([{ status: 'REJECTED', amountClaimed: 5, amountPaid: 0 }])).toBe('REJECTED');
  });
});
