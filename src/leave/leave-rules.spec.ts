import { accrualAmount, canTake, cappedAmount, consumesBalance, dueAccruals, DEFAULT_LEAVE_POLICY, leaveDays, nextAccrual } from './leave-rules';

const d = (s: string) => new Date(`${s}T00:00:00`);
const monthly = { annualDays: 30, accrual: 'MONTHLY' as const };
const yearly = { annualDays: 30, accrual: 'YEARLY' as const };

describe('leave days', () => {
  it('counts calendar days, first and last included', () => {
    expect(leaveDays(d('2026-12-03'), d('2026-12-06'))).toBe(4); // Thu → Sun: 4 calendar days
    expect(leaveDays(d('2026-12-06'), d('2026-12-06'))).toBe(1);
    expect(leaveDays('2026-02-27', '2026-03-02')).toBe(4); // across the month end
    expect(leaveDays(d('2026-12-06'), d('2026-12-05'))).toBe(0);
  });
  it('ignores the time of day (staff leave is stored with a time)', () => {
    expect(leaveDays(new Date('2026-12-03T23:30:00'), new Date('2026-12-04T00:10:00'))).toBe(2);
  });
});

describe('earning (monthly, the default)', () => {
  it('a newcomer gets the first month on the day they join', () => {
    const due = dueAccruals(monthly, d('2026-12-06'), d('2026-12-06'));
    expect(due).toEqual([{ key: 'ACCRUAL:M:2026-12', date: d('2026-12-06'), amount: 2.5 }]);
  });
  it('then 2.5 days on each monthly anniversary, caught up if the job missed days', () => {
    const due = dueAccruals(monthly, d('2026-09-15'), d('2026-12-20'));
    expect(due.map((x) => x.key)).toEqual(['ACCRUAL:M:2026-09', 'ACCRUAL:M:2026-10', 'ACCRUAL:M:2026-11', 'ACCRUAL:M:2026-12']);
    expect(dueAccruals(monthly, d('2026-09-15'), d('2026-12-14')).length).toBe(3); // the 15th not reached yet
  });
  it('a period already in the ledger is never added again', () => {
    const done = new Set(['ACCRUAL:M:2026-09', 'ACCRUAL:M:2026-10']);
    expect(dueAccruals(monthly, d('2026-09-15'), d('2026-11-20'), { done }).map((x) => x.key)).toEqual(['ACCRUAL:M:2026-11']);
  });
  it('a member who joined on the 31st earns on the last day of shorter months', () => {
    const due = dueAccruals(monthly, d('2026-01-31'), d('2026-03-31'));
    expect(due.map((x) => x.date.getDate())).toEqual([31, 28, 31]);
  });
  it('members whose balance predates the policy earn only from its start', () => {
    const due = dueAccruals(monthly, d('2024-03-10'), d('2026-12-20'), { from: d('2026-11-01') });
    expect(due.map((x) => x.key)).toEqual(['ACCRUAL:M:2026-11', 'ACCRUAL:M:2026-12']);
  });
  it('another yearly amount gives another monthly amount', () => {
    expect(accrualAmount({ annualDays: 24, accrual: 'MONTHLY' })).toBe(2);
    expect(accrualAmount({ annualDays: 22, accrual: 'MONTHLY' })).toBe(1.83);
  });
  it('says when the next days come', () => {
    expect(nextAccrual(monthly, d('2026-09-15'), d('2026-12-20'))).toEqual({ date: d('2027-01-15'), amount: 2.5 });
  });
});

describe('earning (yearly)', () => {
  it('everything on joining, then on each anniversary', () => {
    const due = dueAccruals(yearly, d('2024-03-10'), d('2026-12-20'));
    expect(due.map((x) => [x.key, x.amount])).toEqual([
      ['ACCRUAL:Y:2024-03-10', 30],
      ['ACCRUAL:Y:2025-03-10', 30],
      ['ACCRUAL:Y:2026-03-10', 30],
    ]);
  });
});

describe('cap, leave types, advance', () => {
  it('never adds beyond the maximum balance, never negative', () => {
    expect(cappedAmount(2.5, 40, 45)).toBe(2.5);
    expect(cappedAmount(2.5, 44, 45)).toBe(1);
    expect(cappedAmount(2.5, 45, 45)).toBe(0);
    expect(cappedAmount(2.5, 50, 45)).toBe(0);
  });
  it('sick and conference leave do not use the balance by default', () => {
    expect(consumesBalance(DEFAULT_LEAVE_POLICY, 'VACATION')).toBe(true);
    expect(consumesBalance(DEFAULT_LEAVE_POLICY, 'SICK')).toBe(false);
    expect(consumesBalance(DEFAULT_LEAVE_POLICY, 'CONFERENCE')).toBe(false);
  });
  it('a leave must fit in the balance plus the days of advance', () => {
    expect(canTake({ advanceDays: 0 }, 2.5, 3)).toBe(false);
    expect(canTake({ advanceDays: 0 }, 3, 3)).toBe(true);
    expect(canTake({ advanceDays: 5 }, 2.5, 7)).toBe(true);
    expect(canTake({ advanceDays: 5 }, 2.5, 8)).toBe(false);
  });
});
