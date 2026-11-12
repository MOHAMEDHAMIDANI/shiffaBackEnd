import { allocateFifo, checkCreditLimit, creditAging } from './credits-math';

describe('credits math', () => {
  it('enforces the credit limit', () => {
    expect(checkCreditLimit(3000_00, 1500_00, 5000_00)).toEqual({ ok: true });
    expect(checkCreditLimit(3000_00, 2000_00, 5000_00)).toEqual({ ok: true });
    expect(checkCreditLimit(4000_00, 1500_00, 5000_00)).toEqual({ ok: false, reason: 'OVER_LIMIT', available: 1000 });
    expect(checkCreditLimit(6000_00, 100, 5000_00)).toEqual({ ok: false, reason: 'OVER_LIMIT', available: 0 });
  });

  it('applies payments to the oldest debts first', () => {
    const res = allocateFifo(
      [
        { id: 'b', amountCents: 500, date: '2026-10-05' },
        { id: 'a', amountCents: 1000, date: '2026-10-01' },
        { id: 'c', amountCents: 300, date: '2026-10-09' },
      ],
      1200,
    );
    expect(res.map((r) => [r.id, r.outstandingCents])).toEqual([['a', 0], ['b', 300], ['c', 300]]);
    expect(allocateFifo([{ id: 'a', amountCents: 100, date: '2026-01-01' }], 0)[0]!.outstandingCents).toBe(100);
  });

  it('ages debts', () => {
    const now = new Date('2026-11-11T12:00:00Z');
    expect(creditAging('2026-11-01', now)).toBe('0_30');
    expect(creditAging('2026-09-01', now)).toBe('60_90');
    expect(creditAging('2026-01-01', now)).toBe('90_plus');
  });
});
