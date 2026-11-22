jest.mock('./clinic_queue.service', () => ({ ClinicQueueService: class {} }));

import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ServiceQueueService, withServiceHours } from './service-queue.service';
import { NoHospitalAppointmentsGuard } from 'src/appointment/no-hospital-appointments.guard';
import { queue_session_status } from 'src/common/enum/all.enum';
import { resolveQueueWindows } from 'src/working_hours/working-hours.service';

const branch: any = { id: 'b1', clinicId: 'h1', openDays: ['sunday', 'monday'], openingTime: '08:00', closingTime: '16:00' };

describe('service hours', () => {
  const ctx = (b: any) => ({ branch: b, doctorId: null, rows: [], queueSchedule: null });

  it('follow the branch when the service has none', () => {
    const b = withServiceHours(branch, { openDays: null, openingTime: null, closingTime: null });
    expect(resolveQueueWindows(ctx(b), 0)).toEqual([{ start: '08:00', end: '16:00' }]);
    expect(resolveQueueWindows(ctx(b), 2)).toEqual([]); // tuesday: branch closed
  });

  it("use the service's own days and hours when set", () => {
    const b = withServiceHours(branch, { openDays: ['tuesday'], openingTime: '13:00', closingTime: '18:30' });
    expect(resolveQueueWindows(ctx(b), 2)).toEqual([{ start: '13:00', end: '18:30' }]);
    expect(resolveQueueWindows(ctx(b), 0)).toEqual([]);
  });
});

describe('ServiceQueueService.callNext', () => {
  function build(opts: { member?: any; isDoctor?: boolean; status?: queue_session_status }) {
    const session = { id: 's1', status: opts.status ?? queue_session_status.OPEN, openedAt: new Date() };
    const queries: string[] = [];
    const dataSource: any = {
      query: jest.fn(async (sql: string) => {
        queries.push(sql);
        if (sql.includes('FROM service_member')) return opts.member ? [opts.member] : [];
        if (sql.includes('FROM doctor')) return opts.isDoctor ? [{ id: 'd1' }] : [];
        if (sql.includes('UPDATE queue_ticket')) return [{ id: 't1' }];
        if (sql.includes('FROM queue_ticket')) return [{ id: 't2' }];
        return [];
      }),
    };
    const queue: any = { callNext: jest.fn(async (_s, _u, id) => ({ id })) };
    const svc = new ServiceQueueService(dataSource, queue, {} as any, { windowsFor: async () => [] } as any, { closure: async () => ({ closed: false }) } as any);
    jest.spyOn(svc as any, 'todaySession').mockResolvedValue({ target: { kind: 'SERVICE' }, session, windows: [] });
    return { svc, queue, queries };
  }

  it('a doctor of the service claims the next patient', async () => {
    const { svc, queue, queries } = build({ member: { doctorId: 'd1' }, isDoctor: true });
    await expect(svc.callNext('svc', 'u1')).resolves.toEqual({ id: 't1' });
    expect(queries.some((q) => q.includes('FOR UPDATE SKIP LOCKED'))).toBe(true);
    expect(queue.callNext).toHaveBeenCalledWith('s1', 'u1', 't1');
  });

  it('a doctor outside the service is refused', async () => {
    const { svc } = build({ isDoctor: true });
    await expect(svc.callNext('svc', 'u1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('reception calls the next unassigned patient', async () => {
    const { svc, queue } = build({});
    await svc.callNext('svc', 'u-rec');
    expect(queue.callNext).toHaveBeenCalledWith('s1', 'u-rec', 't2');
  });

  it('nobody is called while the queue is not open', async () => {
    const { svc } = build({ member: { doctorId: 'd1' }, isDoctor: true, status: queue_session_status.PAUSED });
    await expect(svc.callNext('svc', 'u1')).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('NoHospitalAppointmentsGuard', () => {
  const SLOT = '11111111-1111-4111-8111-111111111111';
  const ctx = (body: any): any => ({ switchToHttp: () => ({ getRequest: () => ({ body }) }) });
  const guard = (row: any) => new NoHospitalAppointmentsGuard({ query: async () => (row ? [row] : []) } as any);

  it('refuses a booking in a hospital', async () => {
    await expect(guard({ own: 'HOSPITAL' }).canActivate(ctx({ slotId: SLOT }))).rejects.toBeInstanceOf(BadRequestException);
  });
  it('lets a clinic booking through unchanged', async () => {
    await expect(guard({ own: 'CLINIC' }).canActivate(ctx({ slotId: SLOT }))).resolves.toBe(true);
  });
  it('does nothing without a slot or facility', async () => {
    await expect(guard(null).canActivate(ctx({}))).resolves.toBe(true);
  });
});
