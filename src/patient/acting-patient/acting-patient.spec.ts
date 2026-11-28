import { ForbiddenException } from '@nestjs/common';
import { ActingPatientService } from './acting-patient.service';
import { ActingPatientGuard } from './acting-patient.guard';
import { PatientAccessService } from '../patient-access.service';

const SELF = '11111111-1111-4111-8111-111111111111';
const CHILD = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

/** Tiny fake DataSource: answers the two queries the service makes. */
function fakeDs(links: Array<{ patient: string; permission: string }>) {
  return {
    query: async (sql: string, params: any[]) => {
      if (sql.includes('FROM patient WHERE user_id')) return params[0] === USER ? [{ id: SELF }] : [];
      if (sql.includes('FROM family_link')) {
        const hit = links.find((l) => l.patient === params[0] && params[1] === USER);
        if (!hit) return [];
        // hasFamilyAccess passes the allowed permission list as $3
        if (Array.isArray(params[2]) && !params[2].includes(hit.permission)) return [];
        return [{ id: 'link-1', permission: hit.permission }];
      }
      return [];
    },
  } as any;
}

describe('ActingPatientService', () => {
  it('no header → the caller acting for themself', async () => {
    const svc = new ActingPatientService(fakeDs([]));
    await expect(svc.resolve(USER, undefined, 'BOOK')).resolves.toMatchObject({ patientId: SELF, isSelf: true });
  });

  it('header = own patient → self', async () => {
    const svc = new ActingPatientService(fakeDs([]));
    await expect(svc.resolve(USER, SELF, 'MANAGE')).resolves.toMatchObject({ isSelf: true });
  });

  it('linked member with enough rights → acting for them', async () => {
    const svc = new ActingPatientService(fakeDs([{ patient: CHILD, permission: 'MANAGE' }]));
    await expect(svc.resolve(USER, CHILD, 'BOOK')).resolves.toMatchObject({
      patientId: CHILD,
      isSelf: false,
      permission: 'MANAGE',
    });
  });

  it('VIEW link cannot book', async () => {
    const svc = new ActingPatientService(fakeDs([{ patient: CHILD, permission: 'VIEW' }]));
    await expect(svc.resolve(USER, CHILD, 'BOOK')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('no link → 403, garbage header → 403', async () => {
    const svc = new ActingPatientService(fakeDs([]));
    await expect(svc.resolve(USER, OTHER, 'VIEW')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(svc.resolve(USER, 'not-a-uuid', 'VIEW')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('ActingPatientGuard', () => {
  const ctx = (req: any, res: any, level?: string) =>
    ({
      getType: () => 'http',
      getHandler: () => null,
      getClass: () => null,
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }),
      level,
    }) as any;
  const reflectorFor = (level?: string) => ({ getAllAndOverride: () => level }) as any;

  it('ignores the header on routes that are not acting-aware', async () => {
    const headers: Record<string, string> = {};
    const res = { setHeader: (k: string, v: string) => (headers[k] = v) };
    const req: any = { headers: { 'x-acting-patient-id': CHILD }, user: { sub: USER } };
    const guard = new ActingPatientGuard(reflectorFor(undefined), new ActingPatientService(fakeDs([])));
    await expect(guard.canActivate(ctx(req, res))).resolves.toBe(true);
    expect(req.actingPatient).toBeUndefined();
    expect(headers['x-acting-patient-ignored']).toBe('1');
  });

  it('resolves the member on acting-aware routes', async () => {
    const req: any = { headers: { 'x-acting-patient-id': CHILD }, user: { sub: USER } };
    const guard = new ActingPatientGuard(
      reflectorFor('VIEW'),
      new ActingPatientService(fakeDs([{ patient: CHILD, permission: 'VIEW' }])),
    );
    await guard.canActivate(ctx(req, {}));
    expect(req.actingPatient).toMatchObject({ patientId: CHILD, isSelf: false });
  });
});

describe('PatientAccessService family access', () => {
  it('VIEW reads but does not contribute; MANAGE contributes; never clinical', async () => {
    const ds = fakeDs([{ patient: CHILD, permission: 'VIEW' }]);
    const access = new PatientAccessService(ds);
    const user = { sub: USER };
    await expect(access.hasFamilyAccess(user, CHILD, 'VIEW')).resolves.toBe(true);
    await expect(access.hasFamilyAccess(user, CHILD, 'MANAGE')).resolves.toBe(false);

    const ds2 = fakeDs([{ patient: CHILD, permission: 'MANAGE' }]);
    const access2 = new PatientAccessService(ds2);
    await expect(access2.hasFamilyAccess(user, CHILD, 'MANAGE')).resolves.toBe(true);
    await expect(access2.canClinicalPatient(user, CHILD)).resolves.toBe(false);
  });
});
