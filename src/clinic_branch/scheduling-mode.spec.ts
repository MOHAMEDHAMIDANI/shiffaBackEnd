import { algeriaNow, branchHoursNow } from './scheduling-mode';

// Algeria = UTC+1. 2026-11-23 is a Monday.
const at = (utcIso: string) => new Date(utcIso);
const branch = { openDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'sunday'], openingTime: '08:00:00', closingTime: '16:30:00' } as any;

describe('branch opening hours (shared queue)', () => {
  it('uses Algeria time, not the server clock', () => {
    // 23:30 UTC on Sunday = 00:30 Monday in Algeria
    const t = algeriaNow(at('2026-11-22T23:30:00Z'));
    expect(t.date).toBe('2026-11-23');
    expect(t.hhmm).toBe('00:30');
    expect(t.weekday).toBe(1);
  });

  it('closed before opening time', () => {
    const h = branchHoursNow(branch, at('2026-11-23T06:59:00Z')); // 07:59 Algeria
    expect(h.openToday).toBe(true);
    expect(h.isOpenNow).toBe(false);
    expect(h.afterClosing).toBe(false);
  });

  it('open from opening time until just before closing time', () => {
    expect(branchHoursNow(branch, at('2026-11-23T07:00:00Z')).isOpenNow).toBe(true); // 08:00
    expect(branchHoursNow(branch, at('2026-11-23T15:29:00Z')).isOpenNow).toBe(true); // 16:29
  });

  it('closed from closing time', () => {
    const h = branchHoursNow(branch, at('2026-11-23T15:30:00Z')); // 16:30
    expect(h.isOpenNow).toBe(false);
    expect(h.afterClosing).toBe(true);
  });

  it('closed all day on a day the branch is not open (Friday)', () => {
    const h = branchHoursNow(branch, at('2026-11-27T10:00:00Z'));
    expect(h.openToday).toBe(false);
    expect(h.isOpenNow).toBe(false);
  });

  it('falls back to 08:00–17:00 when hours are missing', () => {
    const h = branchHoursNow({ openDays: ['monday'], openingTime: null, closingTime: null } as any, at('2026-11-23T15:30:00Z'));
    expect(h.opensAt).toBe('08:00');
    expect(h.closesAt).toBe('17:00');
    expect(h.isOpenNow).toBe(true); // 16:30 < 17:00
  });
});
