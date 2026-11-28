import { RadiologyBookingService, localDay } from './radiology-booking.service';

const CLINIC = 'c1';
const exam = { id: 'e1', clinicId: CLINIC, modality: 'CT', durationMin: 30, isActive: true, onlineBookable: true } as any;

/** A day one week ahead (never "today", so no slot is in the past). */
function futureDay(dow: number) {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  while (d.getDay() !== dow) d.setDate(d.getDate() + 1);
  return localDay(d);
}

function make(windows: any[], busy: Array<{ hhmm: string; duration?: number }>, day: string) {
  const [y, m, dd] = day.split('-').map(Number);
  const examRepo: any = { findOne: async () => exam };
  const scheduleRepo: any = { find: async ({ where }: any) => windows.filter((w) => w.dayOfWeek === where.dayOfWeek) };
  const dataSource: any = {
    query: async () =>
      busy.map((b) => {
        const [h, mi] = b.hhmm.split(':').map(Number);
        return { start: new Date(y, m - 1, dd, h, mi), duration: b.duration ?? 30 };
      }),
  };
  const none: any = {};
  return new RadiologyBookingService(examRepo, scheduleRepo, none, none, none, none, none, none, dataSource, none, none, { closure: async () => ({ closed: false }) } as any, none);
}

const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

describe('RadiologyBookingService.getSlots', () => {
  const day = futureDay(1); // a Monday
  const monday = { modality: 'CT', dayOfWeek: 1, openTime: '08:00', closeTime: '10:00', parallelCapacity: 1 };

  it('cuts the opening window into exam-length slots', async () => {
    const slots = await make([monday], [], day).getSlots(CLINIC, 'e1', day);
    expect(slots.map((s) => hhmm(s.start))).toEqual(['08:00', '08:30', '09:00', '09:30']);
  });

  it('hides a slot taken by another CT exam (one scanner)', async () => {
    const slots = await make([monday], [{ hhmm: '08:30' }], day).getSlots(CLINIC, 'e1', day);
    expect(slots.map((s) => hhmm(s.start))).toEqual(['08:00', '09:00', '09:30']);
  });

  it('keeps the slot while capacity remains (two scanners)', async () => {
    const two = { ...monday, parallelCapacity: 2 };
    const slots = await make([two], [{ hhmm: '08:30' }], day).getSlots(CLINIC, 'e1', day);
    const s = slots.find((x) => hhmm(x.start) === '08:30');
    expect(s?.available).toBe(1);
  });

  it('blocks every slot an overlapping long exam covers', async () => {
    const slots = await make([monday], [{ hhmm: '08:15', duration: 60 }], day).getSlots(CLINIC, 'e1', day);
    expect(slots.map((s) => hhmm(s.start))).toEqual(['09:30']);
  });

  it('returns nothing on a closed day', async () => {
    const tuesday = futureDay(2);
    expect(await make([monday], [], tuesday).getSlots(CLINIC, 'e1', tuesday)).toEqual([]);
  });

  it('never offers a time in the past', async () => {
    const today = localDay();
    const all = { ...monday, dayOfWeek: new Date().getDay(), openTime: '00:00', closeTime: '23:59' };
    const slots = await make([all], [], today).getSlots(CLINIC, 'e1', today);
    expect(slots.every((s) => new Date(s.start).getTime() > Date.now())).toBe(true);
  });
});
