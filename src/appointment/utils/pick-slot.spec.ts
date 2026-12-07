import { pickSlot, PlanSlot } from './pick-slot';

const grid = (starts: string[], len: number, booked: string[] = []): PlanSlot[] =>
  starts.map((s) => {
    const [h, m] = s.split(':').map(Number);
    const e = h * 60 + m + len;
    return { startTime: `${s}:00`, endTime: `${String(Math.floor(e / 60)).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}:00`, free: !booked.includes(s) };
  });

describe('pickSlot (book merge)', () => {
  it('keeps the same time when that slot is free', () => {
    expect(pickSlot(grid(['08:00', '08:30'], 30), '08:30')).toEqual({ startTime: '08:30', same: true });
  });
  it('moves to the nearest free slot when the grids differ', () => {
    // 2-hour facility slots, doctor booking at 08:42
    expect(pickSlot(grid(['07:00', '09:00', '11:00'], 120), '08:42')).toEqual({ startTime: '09:00', same: false });
  });
  it('skips slots already given to another moved booking', () => {
    const taken = new Set(['09:00']);
    expect(pickSlot(grid(['07:00', '09:00'], 120), '08:42', taken)).toEqual({ startTime: '07:00', same: false });
  });
  it('gives up when nothing free is close enough', () => {
    expect(pickSlot(grid(['08:00', '15:00'], 30, ['08:00']), '08:00')).toBeNull();
  });
  it('closed day: no place', () => {
    expect(pickSlot([], '10:00')).toBeNull();
  });
});
