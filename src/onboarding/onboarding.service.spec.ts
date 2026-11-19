import { BadRequestException } from '@nestjs/common';
import { OnboardingService } from './onboarding.service';

const FAC = '11111111-1111-1111-1111-111111111111';

function setup(opts: { worksAt?: boolean; doctorId?: string | null; counts?: Record<string, number> } = {}) {
  const rows: any[] = [];
  let prefs: any = null;
  const progressRepo: any = {
    find: jest.fn(async ({ where }) => rows.filter((r) => r.userId === where.userId && r.portal === where.portal && r.facilityKey === where.facilityKey)),
    findOne: jest.fn(async ({ where }) => rows.find((r) => Object.entries(where).every(([k, v]) => r[k] === v)) || null),
    create: jest.fn((x) => ({ ...x })),
    save: jest.fn(async (x) => {
      const r = { id: String(rows.length + 1), ...x };
      rows.push(r);
      return r;
    }),
    update: jest.fn(async (id, patch) => Object.assign(rows.find((r) => r.id === id), patch)),
    delete: jest.fn(async (where) => {
      for (let i = rows.length - 1; i >= 0; i--) if (Object.entries(where).every(([k, v]) => rows[i][k] === v)) rows.splice(i, 1);
    }),
  };
  const prefsRepo: any = {
    findOne: jest.fn(async () => prefs),
    create: jest.fn((x) => ({ ...x })),
    save: jest.fn(async (x) => (prefs = { ...x })),
  };
  const dataSource: any = {
    query: jest.fn(async (sql: string) => {
      if (sql.includes('UNION SELECT 1')) return opts.worksAt ? [{ '?column?': 1 }] : [];
      if (sql.startsWith('SELECT id FROM doctor')) return opts.doctorId ? [{ id: opts.doctorId }] : [];
      for (const [needle, n] of Object.entries(opts.counts || {})) if (sql.includes(needle)) return [{ n: String(n) }];
      return [{ n: '0' }];
    }),
  };
  const service = new OnboardingService(progressRepo, prefsRepo, dataSource);
  return { service, rows, dataSource, getPrefs: () => prefs };
}

describe('OnboardingService', () => {
  it('rejects unknown portals and invalid tour ids', async () => {
    const { service } = setup();
    await expect(service.getState('u1', 'nope')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setTour('u1', 'clinic', undefined, 'bad id!', 'COMPLETED')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('works for any role / portal without crashing (staff, solo doctor, patient)', async () => {
    for (const portal of ['clinic', 'doctor', 'staff', 'pharmacy', 'radiology', 'lab', 'patient']) {
      const { service } = setup();
      const st = await service.getState('u1', portal);
      expect(st.portal).toBe(portal);
      expect(st.prefs).toEqual({ autoOffer: true, checklistDismissed: false });
    }
  });

  it('ignores a facility the caller does not work at (no facts leak)', async () => {
    const { service, dataSource } = setup({ worksAt: false, counts: { 'FROM clinic_branch WHERE clinic_id': 3 } });
    const st = await service.getState('u1', 'clinic', FAC);
    expect(st.facilityId).toBeNull();
    expect(st.facts.branches).toBeUndefined();
    expect(dataSource.query.mock.calls.some(([sql]: [string]) => sql.includes('FROM doctor_branch_associations'))).toBe(false);
  });

  it('returns facility facts for a facility the caller works at', async () => {
    const { service } = setup({
      worksAt: true,
      counts: { 'COUNT(DISTINCT c.id)': 1, 'FROM doctor_branch_associations': 2, 'FROM clinic_branch WHERE clinic_id': 3 },
    });
    const st = await service.getState('u1', 'clinic', FAC);
    expect(st.facilityId).toBe(FAC);
    expect(st.facts).toMatchObject({ facilities: 1, doctors: 2, branches: 3, appointments: 0 });
  });

  it('adds doctor facts for doctors and patient facts on the patient portal', async () => {
    const doc = await setup({ doctorId: 'd1', counts: { 'FROM visit WHERE doctor_id': 4 } }).service.getState('u1', 'doctor');
    expect(doc.facts.myVisits).toBe(4);
    const pat = await setup({ counts: { 'FROM queue_ticket WHERE user_id': 2 } }).service.getState('u1', 'patient');
    expect(pat.facts.myTickets).toBe(2);
    expect(pat.facts.myVisits).toBeUndefined();
  });

  it('a failing facts query counts as 0 instead of failing the request', async () => {
    const { service, dataSource } = setup({ worksAt: true });
    dataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('UNION SELECT 1')) return [{}];
      throw new Error('relation does not exist');
    });
    const st = await service.getState('u1', 'clinic', FAC);
    expect(st.facts.doctors).toBe(0);
  });

  it('completed tours stay completed; dismissed can become completed', async () => {
    const { service } = setup();
    await service.setTour('u1', 'clinic', undefined, 'clinic.queue', 'DISMISSED');
    expect((await service.getState('u1', 'clinic')).tours['clinic.queue']).toBe('DISMISSED');
    await service.setTour('u1', 'clinic', undefined, 'clinic.queue', 'COMPLETED');
    await service.setTour('u1', 'clinic', undefined, 'clinic.queue', 'DISMISSED');
    expect((await service.getState('u1', 'clinic')).tours['clinic.queue']).toBe('COMPLETED');
  });

  it('progress is per portal and per facility', async () => {
    const { service } = setup({ worksAt: true });
    await service.setTour('u1', 'clinic', FAC, 'clinic.billing', 'COMPLETED');
    expect((await service.getState('u1', 'clinic', FAC)).tours['clinic.billing']).toBe('COMPLETED');
    expect((await service.getState('u1', 'clinic')).tours['clinic.billing']).toBeUndefined();
    expect((await service.getState('u1', 'doctor', FAC)).tours['clinic.billing']).toBeUndefined();
  });

  it('reset clears the portal progress and re-shows its checklist', async () => {
    const { service } = setup();
    await service.setTour('u1', 'clinic', undefined, 'clinic.queue', 'COMPLETED');
    await service.setTour('u1', 'doctor', undefined, 'clinic.queue', 'COMPLETED');
    await service.updatePrefs('u1', { checklistDismissed: { portal: 'clinic', value: true } });
    expect((await service.getState('u1', 'clinic')).prefs.checklistDismissed).toBe(true);
    await service.reset('u1', 'clinic');
    const st = await service.getState('u1', 'clinic');
    expect(st.tours).toEqual({});
    expect(st.prefs.checklistDismissed).toBe(false);
    expect((await service.getState('u1', 'doctor')).tours['clinic.queue']).toBe('COMPLETED');
  });

  it('prefs: auto-offer toggle and per-portal checklist dismissal', async () => {
    const { service } = setup();
    expect(await service.updatePrefs('u1', { autoOffer: false })).toEqual({ autoOffer: false, checklistDismissed: [] });
    const r = await service.updatePrefs('u1', { checklistDismissed: { portal: 'pharmacy', value: true } });
    expect(r).toEqual({ autoOffer: false, checklistDismissed: ['pharmacy'] });
    await expect(service.updatePrefs('u1', { checklistDismissed: { portal: 'x', value: true } })).rejects.toBeInstanceOf(BadRequestException);
  });
});
