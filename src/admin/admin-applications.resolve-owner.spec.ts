jest.mock('src/notification/services/notification-orchestrator.service', () => ({ NotificationOrchestrator: class {} }));
jest.mock('src/notification/channels/email.channel', () => ({ EmailChannel: class {} }));
jest.mock('src/clinic/clinic.service', () => ({ ClinicService: class {} }));
jest.mock('src/subscription/subscription-lifecycle.service', () => ({ SubscriptionLifecycleService: class {} }));
jest.mock('src/subscription/subscription-renewal.service', () => ({ SubscriptionRenewalService: class {} }));
jest.mock('./admin-directory.service', () => ({ AdminDirectoryService: class {} }));

import { AdminApplicationsService } from './admin-applications.service';
import { role_type } from 'src/common/enum/all.enum';

/** resolveOwner: one-click approval reuses an existing account, or creates the owner. */
describe('AdminApplicationsService.resolveOwner', () => {
  function build(opts: { existingUser?: any; existingOwner?: any }) {
    const saved: any[] = [];
    const users = { findOne: jest.fn(async () => opts.existingUser ?? null) };
    const owners = {
      findOne: jest.fn(async () => opts.existingOwner ?? null),
      create: jest.fn((x: any) => x),
      save: jest.fn(async (x: any) => {
        saved.push(x);
        return x;
      }),
    };
    const dataSource: any = { getRepository: (e: any) => (e.name === 'UserEntity' ? users : owners) };
    const appRepo: any = { save: jest.fn(async (x: any) => x) };
    const directory: any = { createOwnerAccount: jest.fn(async (p: any, role: string) => ({ id: 'new-user', ...p, role })) };
    const svc = new AdminApplicationsService(appRepo, dataSource, directory, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any);
    return { svc, saved, directory, appRepo };
  }
  const app: any = { id: 'a1', licenseNumber: 'LIC-1', createdOwnerId: null };
  const dto: any = { owner: { firstName: 'Amine', lastName: 'Bey', email: 'Amine@X.dz', phoneNumber: '+213555123456' } };

  it('creates a new owner account when nobody has that e-mail or phone', async () => {
    const { svc, directory } = build({});
    const user = await (svc as any).resolveOwner({ ...app }, dto, role_type.CLINIC_OWNER);
    expect(directory.createOwnerAccount).toHaveBeenCalledTimes(1);
    expect(user.id).toBe('new-user');
  });

  it('reuses an existing patient: keeps the role, adds an owner record', async () => {
    const patient = { id: 'u-patient', role: role_type.PATIENT, email: 'amine@x.dz', phoneNumber: '+213555123456' };
    const { svc, saved, directory } = build({ existingUser: patient });
    const a = { ...app };
    const user = await (svc as any).resolveOwner(a, dto, role_type.CLINIC_OWNER);
    expect(directory.createOwnerAccount).not.toHaveBeenCalled();
    expect(user.id).toBe('u-patient');
    expect(user.role).toBe(role_type.PATIENT);
    expect(user.reused).toBe(true);
    expect(saved[0]).toMatchObject({ userId: 'u-patient', maxClinics: 1, isVerified: true });
    expect(a.createdOwnerId).toBe('u-patient');
  });

  it('makes room when an existing owner already reached the clinic limit', async () => {
    const ownerUser = { id: 'u-owner', role: role_type.CLINIC_OWNER };
    const ownerRow = { userId: 'u-owner', maxClinics: 1, clinics: [{ id: 'c1' }] };
    const { svc, saved } = build({ existingUser: ownerUser, existingOwner: ownerRow });
    await (svc as any).resolveOwner({ ...app }, dto, role_type.CLINIC_OWNER);
    expect(saved[0].maxClinics).toBe(2);
  });
});
