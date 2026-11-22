import { ensurePatientProfile } from './ensure-patient-profile';
import { PatientRxService } from 'src/pharmacy/rx-journey/patient-rx.service';
import { ClinicService } from 'src/clinic/clinic.service';
import { BadRequestException, ForbiddenException } from '@nestjs/common';

/** Minimal EntityManager whose patient repository is an in-memory list. */
function managerWith(rows: any[], opts: { failSaveWith?: any } = {}) {
  const repo = {
    findOne: jest.fn(async ({ where }: any) => rows.find((r) => r.userId === where.userId) ?? null),
    create: jest.fn((v: any) => ({ ...v })),
    save: jest.fn(async (v: any) => {
      if (opts.failSaveWith) {
        const err = opts.failSaveWith;
        opts.failSaveWith = null;
        rows.push({ id: 'p-race', userId: v.userId });
        throw err;
      }
      const saved = { id: `p-${rows.length + 1}`, ...v };
      rows.push(saved);
      return saved;
    }),
  };
  return { manager: { getRepository: () => repo } as any, repo };
}

describe('ensurePatientProfile (every account is also a patient)', () => {
  const user = { id: 'u1', firstName: 'Amina', lastName: 'Ben', phoneNumber: '0555' };

  it('creates the profile once, then returns the existing one', async () => {
    const rows: any[] = [];
    const { manager, repo } = managerWith(rows);
    const first = await ensurePatientProfile(manager, user);
    const second = await ensurePatientProfile(manager, user);
    expect(first?.userId).toBe('u1');
    expect(second?.id).toBe(first?.id);
    expect(repo.save).toHaveBeenCalledTimes(1);
    expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ firstName: 'Amina', lastName: 'Ben' }));
  });

  it('returns the profile created by a parallel request on a unique-index clash', async () => {
    const rows: any[] = [];
    const { manager } = managerWith(rows, { failSaveWith: { code: '23505' } });
    const res = await ensurePatientProfile(manager, user);
    expect(res?.id).toBe('p-race');
  });

  it('never throws (a login must not fail because of it)', async () => {
    const manager = { getRepository: () => ({ findOne: jest.fn().mockRejectedValue(new Error('db down')) }) } as any;
    await expect(ensurePatientProfile(manager, user)).resolves.toBeNull();
    await expect(ensurePatientProfile(manager, null)).resolves.toBeNull();
  });
});

describe('PatientRxService.sendFromDoctor (consultation -> chosen pharmacy)', () => {
  const build = (rx: any) => {
    const findOne = jest.fn().mockResolvedValue(rx);
    const dataSource = { getRepository: () => ({ findOne }) } as any;
    const svc = new PatientRxService(dataSource, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, { assertOpen: async () => undefined } as any);
    return svc;
  };

  it('refuses a doctor who did not write the prescription', async () => {
    const svc = build({ id: 'rx1', userId: 'patient-user', doctor: { userId: 'doctor-A' } });
    await expect(svc.sendFromDoctor('doctor-B', 'rx1', 'ph1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('asks to print when the patient has no Shiffa account', async () => {
    const svc = build({ id: 'rx1', userId: null, doctor: { userId: 'doctor-A' } });
    await expect(svc.sendFromDoctor('doctor-A', 'rx1', 'ph1')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates a pickup request for the patient with every remaining line', async () => {
    const rx = {
      id: 'rx1', userId: 'patient-user', doctor: { userId: 'doctor-A' },
      items: [{ id: 'i1', medicationName: 'A', quantity: 2, dispensedQty: 0 }, { id: 'i2', medicationName: 'B', quantity: 1, dispensedQty: 1 }],
    };
    const svc = build(rx);
    (svc as any).requestedItemIds = jest.fn().mockResolvedValue(new Set());
    const create = jest.spyOn(svc, 'createRequests').mockResolvedValue([] as any);
    await svc.sendFromDoctor('doctor-A', 'rx1', 'ph1');
    expect(create).toHaveBeenCalledWith('patient-user', expect.objectContaining({
      prescriptionId: 'rx1',
      fulfillmentMode: 'PICKUP',
      selections: [{ pharmacyId: 'ph1', itemIds: ['i1'] }],
    }));
  });
});

describe('ClinicService.getMyContexts personal space', () => {
  const build = (ownerships: any[], staff: any[]) => {
    const dataSource = {
      getRepository: (e: any) => ({
        find: jest.fn().mockResolvedValue(e === 'ClinicStaffEntity' ? staff : ownerships),
        findOne: jest.fn().mockResolvedValue(null), // not a doctor
      }),
      query: jest.fn().mockResolvedValue([]),
    } as any;
    const svc = Object.create(ClinicService.prototype);
    svc.dataSource = dataSource;
    svc.logger = { warn: jest.fn(), log: jest.fn(), error: jest.fn(), debug: jest.fn() };
    return svc as ClinicService;
  };

  it('adds "My health space" first for an account with facilities', async () => {
    const svc = build([{ clinicId: 'c1', clinic: { id: 'c1', name: 'C', facilityType: 'CLINIC', branches: [] } }], []);
    const ctx = await svc.getMyContexts('u1');
    expect(ctx[0]).toEqual(expect.objectContaining({ role: 'PATIENT', personal: true, facilityId: null }));
    expect(ctx.some((c: any) => c.facilityId === 'c1')).toBe(true);
  });

  it('adds nothing for a plain patient (no facility)', async () => {
    const svc = build([], []);
    const ctx = await svc.getMyContexts('u1');
    expect(ctx).toEqual([]);
  });
});
