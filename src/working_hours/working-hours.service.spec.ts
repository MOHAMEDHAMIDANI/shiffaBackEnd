import {
  phaseOf,
  resolveQueueWindows,
  resolveWorkingDay,
  windowsFromQueueSchedule,
  WorkingContext,
} from './working-hours.service';

const branch: any = {
  id: 'b1',
  clinicId: 'c1',
  openDays: ['lun', 'mar', 'mer', 'jeu', 'dim'], // closed Fri (5) + Sat (6)
  openingTime: '08:00:00',
  closingTime: '16:00:00',
  appointmentDuration: '20 minutes',
  appointmentPreferences: { maxPatientsPerSlot: 2 },
};
const ctx = (over: Partial<WorkingContext> = {}): WorkingContext => ({
  branch,
  doctorId: 'd1',
  rows: [],
  queueSchedule: null,
  ...over,
});
const row = (dayOfWeek: number, extra: any = {}) =>
  ({ dayOfWeek, isAvailable: true, startTime: '09:00', endTime: '13:00', ...extra }) as any;

describe('working hours (appointments + queues)', () => {
  it('doctor without working days follows the branch days and hours', () => {
    const mon = resolveWorkingDay(ctx(), 1);
    expect(mon).toMatchObject({ open: true, start: '08:00:00', end: '16:00:00', source: 'branch', maxPatientsPerSlot: 2 });
    expect(mon.slotDuration).toBe('20 minutes');
    expect(resolveWorkingDay(ctx(), 5).open).toBe(false); // branch closed on Friday
  });

  it('doctor with working days: only those days, with that day hours', () => {
    const c = ctx({ rows: [row(1), row(3, { startTime: '14:00', endTime: '18:00', slotDuration: '15 minutes' })] });
    expect(resolveWorkingDay(c, 1)).toMatchObject({ open: true, start: '09:00:00', end: '13:00:00', source: 'doctor' });
    expect(resolveWorkingDay(c, 3)).toMatchObject({ start: '14:00:00', end: '18:00:00', slotDuration: '15 minutes' });
    expect(resolveWorkingDay(c, 2).open).toBe(false); // works Mon/Wed only, even though the branch is open Tue
    // a working day on a day the branch is closed still counts (doctor's own schedule)
    expect(resolveWorkingDay(ctx({ rows: [row(5)] }), 5).open).toBe(true);
  });

  it('the facility (shared mode) follows the branch', () => {
    const c = ctx({ doctorId: null });
    expect(resolveWorkingDay(c, 0)).toMatchObject({ open: true, start: '08:00:00', end: '16:00:00' });
    expect(resolveWorkingDay(c, 6).open).toBe(false);
  });

  it('queue windows: a break pauses the queue', () => {
    const c = ctx({ rows: [row(1, { startTime: '08:00', endTime: '17:00', breakStartTime: '12:00', breakEndTime: '13:30' })] });
    expect(resolveQueueWindows(c, 1)).toEqual([
      { start: '08:00', end: '12:00' },
      { start: '13:30', end: '17:00' },
    ]);
    expect(resolveQueueWindows(c, 2)).toEqual([]); // not a working day
  });

  it('queue gear settings adjust the queue inside a working day', () => {
    const gear = { morningOpenTime: '07:30', morningCloseTime: '12:00', afternoonOpenTime: '14:00', afternoonCloseTime: '18:00' } as any;
    expect(resolveQueueWindows(ctx({ queueSchedule: gear }), 1)).toEqual([
      { start: '07:30', end: '12:00' },
      { start: '14:00', end: '18:00' },
    ]);
    expect(resolveQueueWindows(ctx({ queueSchedule: gear }), 5)).toEqual([]); // still closed on a non-working day
  });

  it('gear: every partial combination', () => {
    const end = '17:00:00';
    expect(windowsFromQueueSchedule({ morningOpenTime: '08:00', morningCloseTime: '12:00' } as any, end)).toEqual([{ start: '08:00', end: '12:00' }]);
    expect(windowsFromQueueSchedule({ morningOpenTime: '08:00', afternoonCloseTime: '18:00' } as any, end)).toEqual([{ start: '08:00', end: '18:00' }]);
    expect(windowsFromQueueSchedule({ afternoonOpenTime: '14:00', afternoonCloseTime: '18:00' } as any, end)).toEqual([{ start: '14:00', end: '18:00' }]);
    expect(windowsFromQueueSchedule({ morningOpenTime: '08:00' } as any, end)).toEqual([{ start: '08:00', end: '17:00' }]);
    expect(windowsFromQueueSchedule({} as any, end)).toEqual([]);
  });

  it('phase of a time within the windows', () => {
    const w = [
      { start: '08:00', end: '12:00' },
      { start: '14:00', end: '17:00' },
    ];
    expect(phaseOf(w, '07:59')).toBe('before');
    expect(phaseOf(w, '08:00')).toBe('in');
    expect(phaseOf(w, '12:00')).toBe('gap');
    expect(phaseOf(w, '16:59')).toBe('in');
    expect(phaseOf(w, '17:00')).toBe('after');
    expect(phaseOf([], '10:00')).toBe('off');
  });
});
