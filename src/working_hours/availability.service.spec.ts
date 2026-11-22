import { ConflictException } from '@nestjs/common';
import { AvailabilityService, ClosedRange, answerFor } from './availability.service';

describe('answerFor (pure)', () => {
  const vac: ClosedRange = { reason: 'FACILITY_CLOSED', start: '2026-08-10', end: '2026-08-14', kind: 'VACATION' };

  it('start and end days are both closed', () => {
    expect(answerFor([vac], '2026-08-10').closed).toBe(true);
    expect(answerFor([vac], '2026-08-14').closed).toBe(true);
    expect(answerFor([vac], '2026-08-09').closed).toBe(false);
    expect(answerFor([vac], '2026-08-15').closed).toBe(false);
  });

  it('the strongest reason wins: suspended > facility > service > doctor leave', () => {
    const leave: ClosedRange = { reason: 'DOCTOR_ON_LEAVE', start: '2026-08-01', end: '2026-08-31' };
    const svc: ClosedRange = { reason: 'SERVICE_CLOSED', start: '2026-08-12', end: '2026-08-12' };
    expect(answerFor([leave, svc, vac], '2026-08-12').reason).toBe('FACILITY_CLOSED');
    expect(answerFor([leave, svc], '2026-08-12').reason).toBe('SERVICE_CLOSED');
    expect(answerFor([leave], '2026-08-20').reason).toBe('DOCTOR_ON_LEAVE');
    const suspended: ClosedRange = { reason: 'FACILITY_SUSPENDED', start: null, end: null };
    expect(answerFor([vac, suspended], '2026-08-12')).toMatchObject({ reason: 'FACILITY_SUSPENDED', until: null });
  });

  it('"until" follows closures that touch each other', () => {
    const next: ClosedRange = { reason: 'FACILITY_CLOSED', start: '2026-08-15', end: '2026-08-20' };
    expect(answerFor([vac, next], '2026-08-11').until).toBe('2026-08-20');
    const gap: ClosedRange = { reason: 'FACILITY_CLOSED', start: '2026-08-17', end: '2026-08-20' };
    expect(answerFor([vac, gap], '2026-08-11').until).toBe('2026-08-14');
  });
});

describe('AvailabilityService', () => {
  /** Fake DB: answers the scope queries, then the closure / leave queries. */
  function build(opts: { closures?: any[]; leaves?: any[]; clinicActive?: boolean; parentActive?: boolean }) {
    const calls: Array<{ sql: string; params: any[] }> = [];
    const dataSource: any = {
      query: jest.fn(async (sql: string, params: any[]) => {
        calls.push({ sql, params });
        if (sql.includes('FROM clinic c LEFT JOIN clinic p'))
          return [{ id: 'c1', active: opts.clinicActive ?? true, parent: 'h1', parentBranch: 'hb1', parentActive: opts.parentActive ?? true, branchActive: true }];
        if (sql.includes('FROM clinic_branch WHERE id')) return [{ clinic_id: 'c1', active: true }];
        if (sql.includes('FROM facility_closure')) return opts.closures ?? [];
        if (sql.includes('FROM doctor_leave_request')) return opts.leaves ?? [];
        return [];
      }),
    };
    return { svc: new AvailabilityService(dataSource), calls };
  }

  it('a closure of the parent hospital closes its internal facility', async () => {
    const { svc, calls } = build({ closures: [{ start: '2026-08-10', end: '2026-08-12', kind: 'VACATION', serviceId: null }] });
    const a = await svc.closure({ branchId: 'b1' }, '2026-08-11');
    expect(a).toMatchObject({ closed: true, reason: 'FACILITY_CLOSED', until: '2026-08-12' });
    const q = calls.find((c) => c.sql.includes('FROM facility_closure'))!;
    expect(q.params).toEqual(['c1', '2026-08-11', expect.any(String), 'b1', 'h1', 'hb1', null]);
  });

  it('a suspended parent suspends the facility', async () => {
    const { svc } = build({ parentActive: false });
    await expect(svc.closure({ clinicId: 'c1' }, '2026-08-11')).resolves.toMatchObject({ closed: true, reason: 'FACILITY_SUSPENDED' });
  });

  it('an approved doctor leave closes the doctor at that branch', async () => {
    const { svc } = build({ leaves: [{ start: '2026-08-01', end: '2026-08-05', kind: 'VACATION' }] });
    await expect(svc.closure({ branchId: 'b1', doctorId: 'd1' }, '2026-08-03')).resolves.toMatchObject({
      closed: true,
      reason: 'DOCTOR_ON_LEAVE',
      until: '2026-08-05',
    });
    await expect(svc.closure({ branchId: 'b1', doctorId: 'd1' }, '2026-08-06')).resolves.toMatchObject({ closed: false });
  });

  it('assertOpen throws a coded conflict with the reopening date', async () => {
    const { svc } = build({ closures: [{ start: '2026-08-10', end: '2026-08-12', kind: 'HOLIDAY', serviceId: null }] });
    await expect(svc.assertOpen({ clinicId: 'c1' }, '2026-08-10')).rejects.toBeInstanceOf(ConflictException);
    try {
      await svc.assertOpen({ clinicId: 'c1' }, '2026-08-10');
    } catch (e: any) {
      expect(e.getResponse()).toMatchObject({ code: 'FACILITY_CLOSED', until: '2026-08-12', kind: 'HOLIDAY' });
    }
  });

  it('nextOpenDate skips the closed days', async () => {
    const { svc } = build({ closures: [{ start: '2026-08-10', end: '2026-08-12', kind: 'VACATION', serviceId: null }] });
    await expect(svc.nextOpenDate({ clinicId: 'c1' }, '2026-08-10')).resolves.toBe('2026-08-13');
  });

  it('closedDates lists every closed day of a range', async () => {
    const { svc } = build({ closures: [{ start: '2026-08-10', end: '2026-08-11', kind: 'VACATION', serviceId: null }] });
    const days = await svc.closedDates({ clinicId: 'c1' }, '2026-08-09', '2026-08-12');
    expect([...days]).toEqual(['2026-08-10', '2026-08-11']);
  });
});
