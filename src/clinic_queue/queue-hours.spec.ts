import { ClinicQueueService } from './clinic_queue.service';
import { QueueHoursService } from './queue-hours.service';
import { queue_session_status } from 'src/common/enum/all.enum';

// Algeria = UTC+1. 2026-11-23 is a Monday.
const algeria = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(`${date}T00:00:00Z`);
  return new Date(d.getTime() + ((h - 1) * 60 + m) * 60_000);
};

const branch: any = { id: 'b1', clinicId: 'c1', schedulingMode: 'SHARED', openDays: ['lun', 'mar', 'mer', 'jeu', 'dim'], openingTime: '08:00', closingTime: '16:00' };

describe('QueueHoursService.ticketDay (tickets any time)', () => {
  const svc = new QueueHoursService(
    { context: async () => ({ branch, doctorId: null, rows: [], queueSchedule: null }) } as any,
    { closedDates: async () => new Set<string>() } as any,
  );

  it('before opening → today (waits for the opening)', async () => {
    const r = await svc.ticketDay(branch, null, algeria('2026-11-23', '03:00'));
    expect(r).toMatchObject({ date: '2026-11-23', phase: 'before' });
  });

  it('during opening hours → today', async () => {
    expect((await svc.ticketDay(branch, null, algeria('2026-11-23', '10:00'))).date).toBe('2026-11-23');
  });

  it('after closing at night → next open day', async () => {
    expect((await svc.ticketDay(branch, null, algeria('2026-11-23', '22:30'))).date).toBe('2026-11-24');
  });

  it('closed days are skipped (Thu night → Sunday)', async () => {
    expect((await svc.ticketDay(branch, null, algeria('2026-11-26', '21:00'))).date).toBe('2026-11-29');
  });

  it('today closed by staff → next open day', async () => {
    expect((await svc.ticketDay(branch, null, algeria('2026-11-23', '10:00'), true)).date).toBe('2026-11-24');
  });
});

describe('ClinicQueueService.syncQueuesWithHours (open / pause / close at the boundaries)', () => {
  function setup(session: any) {
    const queueRepo: any = {
      findSharedSessionOfDay: jest.fn(async () => session),
      findSessionByDoctorBranchDate: jest.fn(async () => null),
      findOrCreateBranchSession: jest.fn(async () => ({ id: 'new' })),
      findOrCreateSession: jest.fn(),
      updateSession: jest.fn(async () => session),
    };
    const hours: any = { windowsFor: jest.fn(async () => [{ start: '08:00', end: '12:00' }, { start: '14:00', end: '16:00' }]) };
    const svc = new ClinicQueueService(
      queueRepo,
      { publishQueue: jest.fn() } as any,
      { emit: jest.fn() } as any,
      {} as any,
      { find: jest.fn(async () => [branch]) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { query: jest.fn(async () => []) } as any,
      hours,
      { closure: jest.fn(async () => ({ closed: false })) } as any,
    );
    const pause = jest.spyOn(svc, 'pauseQueue').mockResolvedValue({} as any);
    const close = jest.spyOn(svc, 'closeQueue').mockResolvedValue({} as any);
    return { svc, queueRepo, pause, close };
  }

  it('a ticket booked at night (PAUSED, not opened yet) opens at opening time', async () => {
    const session = { id: 's1', status: queue_session_status.PAUSED, openedAt: null };
    const { svc, queueRepo } = setup(session);
    await svc.syncQueuesWithHours(algeria('2026-11-23', '07:59'));
    expect(queueRepo.updateSession).not.toHaveBeenCalled();
    await svc.syncQueuesWithHours(algeria('2026-11-23', '08:00'));
    expect(queueRepo.updateSession).toHaveBeenCalledWith('s1', expect.objectContaining({ status: queue_session_status.OPEN }));
  });

  it('a manual pause in the middle of a period is NOT undone', async () => {
    const session = { id: 's1', status: queue_session_status.PAUSED, openedAt: new Date() };
    const { svc, queueRepo } = setup(session);
    await svc.syncQueuesWithHours(algeria('2026-11-23', '09:59'));
    await svc.syncQueuesWithHours(algeria('2026-11-23', '10:00'));
    expect(queueRepo.updateSession).not.toHaveBeenCalled();
  });

  it('pauses at the break and closes at closing time', async () => {
    const session = { id: 's1', status: queue_session_status.OPEN, openedAt: new Date() };
    const { svc, pause, close } = setup(session);
    await svc.syncQueuesWithHours(algeria('2026-11-23', '11:59'));
    await svc.syncQueuesWithHours(algeria('2026-11-23', '12:00'));
    expect(pause).toHaveBeenCalledWith('s1');
    await svc.syncQueuesWithHours(algeria('2026-11-23', '15:59'));
    await svc.syncQueuesWithHours(algeria('2026-11-23', '16:00'));
    expect(close).toHaveBeenCalledWith('s1');
  });

  it('a queue closed by staff is never reopened', async () => {
    const session = { id: 's1', status: queue_session_status.CLOSED, openedAt: new Date() };
    const { svc, queueRepo } = setup(session);
    await svc.syncQueuesWithHours(algeria('2026-11-23', '13:59'));
    await svc.syncQueuesWithHours(algeria('2026-11-23', '14:00'));
    expect(queueRepo.updateSession).not.toHaveBeenCalled();
    expect(queueRepo.findOrCreateBranchSession).not.toHaveBeenCalled();
  });
});

describe('closures (vacation / holidays / leave) and queues', () => {
  it('a ticket taken during a closure goes to the first open day after it', async () => {
    const svc = new QueueHoursService(
      { context: async () => ({ branch, doctorId: null, rows: [], queueSchedule: null }) } as any,
      { closedDates: async () => new Set(['2026-11-23', '2026-11-24']) } as any,
    );
    // Monday 10:00 during a 2-day closure → Wednesday
    expect((await svc.ticketDay(branch, null, algeria('2026-11-23', '10:00'))).date).toBe('2026-11-25');
  });

  it('the hours sync never opens a closed queue, and closes one still open', async () => {
    const session = { id: 's1', status: queue_session_status.OPEN, openedAt: new Date() };
    const queueRepo: any = {
      findSharedSessionOfDay: jest.fn(async () => session),
      findSessionByDoctorBranchDate: jest.fn(async () => null),
      findOrCreateBranchSession: jest.fn(),
      updateSession: jest.fn(),
    };
    const svc = new ClinicQueueService(
      queueRepo,
      { publishQueue: jest.fn() } as any,
      { emit: jest.fn() } as any,
      {} as any,
      { find: jest.fn(async () => [branch]) } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      { query: jest.fn(async () => []) } as any,
      { windowsFor: jest.fn(async () => [{ start: '08:00', end: '16:00' }]) } as any,
      { closure: jest.fn(async () => ({ closed: true, reason: 'FACILITY_CLOSED', until: '2026-11-30' })) } as any,
    );
    const close = jest.spyOn(svc, 'closeQueue').mockResolvedValue({} as any);
    await svc.syncQueuesWithHours(algeria('2026-11-23', '08:00'));
    expect(close).toHaveBeenCalledWith('s1');
    expect(queueRepo.findOrCreateBranchSession).not.toHaveBeenCalled();
    expect(queueRepo.updateSession).not.toHaveBeenCalled();
  });
});
