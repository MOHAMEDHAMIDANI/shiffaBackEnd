import { formatDateOnly, nextOccurrenceAfter, occurrenceDates } from './recurrence';

const fmt = (ds: Date[]) => ds.map(formatDateOnly);

describe('occurrenceDates', () => {
  it('weekly on the start weekday, N occurrences', () => {
    // 2026-11-16 is a Monday
    expect(fmt(occurrenceDates('2026-11-16', { frequency: 'WEEKLY', interval: 1 }, { count: 4 }))).toEqual([
      '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07',
    ]);
  });

  it('weekly on several weekdays (Mon + Thu)', () => {
    expect(fmt(occurrenceDates('2026-11-16', { frequency: 'WEEKLY', daysOfWeek: [1, 4] }, { count: 5 }))).toEqual([
      '2026-11-16', '2026-11-19', '2026-11-23', '2026-11-26', '2026-11-30',
    ]);
  });

  it('every 2 weeks', () => {
    expect(fmt(occurrenceDates('2026-11-16', { frequency: 'WEEKLY', interval: 2 }, { count: 3 }))).toEqual([
      '2026-11-16', '2026-11-30', '2026-12-14',
    ]);
  });

  it('stops at the until date', () => {
    expect(fmt(occurrenceDates('2026-11-16', { frequency: 'WEEKLY' }, { until: '2026-12-01' }))).toEqual([
      '2026-11-16', '2026-11-23', '2026-11-30',
    ]);
  });

  it('monthly skips months without the day', () => {
    expect(fmt(occurrenceDates('2027-01-31', { frequency: 'MONTHLY' }, { count: 3 }))).toEqual([
      '2027-01-31', '2027-03-31', '2027-05-31',
    ]);
  });

  it('daily every 3 days', () => {
    expect(fmt(occurrenceDates('2026-11-16', { frequency: 'DAILY', interval: 3 }, { count: 3 }))).toEqual([
      '2026-11-16', '2026-11-19', '2026-11-22',
    ]);
  });

  it('never unbounded', () => {
    expect(occurrenceDates('2026-11-16', { frequency: 'DAILY' }).length).toBeLessThanOrEqual(104);
  });

  it('next occurrence after a date', () => {
    const n = nextOccurrenceAfter('2026-11-16', '2026-11-19', { frequency: 'WEEKLY', daysOfWeek: [1, 4] });
    expect(n && formatDateOnly(n)).toBe('2026-11-23');
  });
});
