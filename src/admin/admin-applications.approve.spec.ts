jest.mock('src/notification/services/notification-orchestrator.service', () => ({ NotificationOrchestrator: class {} }));
jest.mock('src/notification/channels/email.channel', () => ({ EmailChannel: class {} }));
jest.mock('src/clinic/clinic.service', () => ({ ClinicService: class {} }));
jest.mock('src/subscription/subscription-lifecycle.service', () => ({ SubscriptionLifecycleService: class {} }));
jest.mock('src/subscription/subscription-renewal.service', () => ({ SubscriptionRenewalService: class {} }));
jest.mock('./admin-directory.service', () => ({ AdminDirectoryService: class {} }));

import { AdminApplicationsService } from './admin-applications.service';

/** approve(): the facility is ready to work — verified, opening days, the plan's departments. */
describe('AdminApplicationsService.approve', () => {
  const order: string[] = [];

  function build(opts: { childFails?: string[] } = {}) {
    order.length = 0;
    const clinicUpdate = jest.fn(async () => undefined);
    const dataSource: any = {
      query: jest.fn(async () => []), // subdomain is free
      getRepository: (e: any) =>
        e.name === 'ClinicEntity'
          ? { update: clinicUpdate }
          : e.name === 'ClinicBranchEntity'
            ? { findOne: jest.fn(async () => ({ id: 'branch-main' })) }
            : { findOne: jest.fn(async () => null) },
    };
    const appRepo: any = { findOne: jest.fn(), save: jest.fn(async (x: any) => x) };
    const clinicService: any = {
      createClinicWithFirstBranch: jest.fn(async () => ({ id: 'clinic-1' })),
      createChildFacility: jest.fn(async (_p: string, _o: string, dto: any) => {
        order.push(`child:${dto.facilityType}`);
        if (opts.childFails?.includes(dto.facilityType)) throw new Error('Plan limit reached');
        return { id: `child-${dto.facilityType}` };
      }),
    };
    const lifecycle: any = {
      getSubscription: jest.fn(async () => ({ id: 'sub' })),
      assignPlanToClinic: jest.fn(async () => order.push('plan')),
    };
    const svc = new AdminApplicationsService(appRepo, dataSource, {} as any, clinicService, lifecycle, {} as any, { emit: jest.fn() } as any, {} as any, {} as any);
    jest.spyOn(svc as any, 'resolveOwner').mockResolvedValue({ id: 'owner-1', firstName: 'Amine', lastName: 'Bey', email: 'a@x.dz', phoneNumber: '+213555123456' });
    const notify = jest.spyOn(svc as any, 'notifyApplicant').mockResolvedValue(undefined);
    return { svc, appRepo, clinicService, clinicUpdate, notify };
  }

  const dto: any = {
    owner: { firstName: 'Amine', lastName: 'Bey', email: 'a@x.dz', phoneNumber: '+213555123456' },
    facility: { facilityType: 'CLINIC', name: 'Clinique Amine', subdomain: 'amine', address: 'Rue 1', wilaya: 'Alger', latitude: 36.7, longitude: 3.0 },
    planId: '00000000-0000-0000-0000-000000000001',
  };
  const application = (extra: any = {}) => ({
    id: 'app-1',
    status: 'PENDING',
    licenseNumber: 'LIC',
    phone: null,
    email: null,
    departments: [{ type: 'LABORATORY' }, { type: 'RADIOLOGY' }],
    ...extra,
  });

  it('creates the departments from the application after the plan, marks verified, sets open days', async () => {
    const { svc, appRepo, clinicService, clinicUpdate, notify } = build();
    appRepo.findOne.mockResolvedValue(application());
    const res: any = await svc.approve('app-1', 'admin', dto);

    expect(order).toEqual(['plan', 'child:LABORATORY', 'child:RADIOLOGY']);
    expect(clinicService.createChildFacility).toHaveBeenCalledWith('clinic-1', 'owner-1', expect.objectContaining({ parentBranchId: 'branch-main' }));
    expect(res.departmentsCreated).toEqual(['LABORATORY', 'RADIOLOGY']);
    expect(res.departmentsSkipped).toEqual([]);
    expect(clinicUpdate).toHaveBeenCalledWith({ id: 'clinic-1' }, { isVerified: true });
    const firstBranch = clinicService.createClinicWithFirstBranch.mock.calls[0][0].firstBranch;
    expect(firstBranch.openDays).toEqual(['dim', 'lun', 'mar', 'mer', 'jeu']);
    // No facility contact: falls back to the owner's
    expect(firstBranch.email).toBe('a@x.dz');
    expect(firstBranch.phoneNumber).toBe('+213555123456');
    expect(notify.mock.calls[0][3]).toMatchObject({ departments: ['Laboratoire', 'Radiologie'] });
  });

  it('still approves when a department is refused (plan limit) and reports it', async () => {
    const { svc, appRepo } = build({ childFails: ['RADIOLOGY'] });
    appRepo.findOne.mockResolvedValue(application());
    const res: any = await svc.approve('app-1', 'admin', dto);
    expect(res.clinicId).toBe('clinic-1');
    expect(res.departmentsCreated).toEqual(['LABORATORY']);
    expect(res.departmentsSkipped).toEqual([{ type: 'RADIOLOGY', reason: 'Plan limit reached' }]);
    expect(res.application.status).toBe('APPROVED');
  });

  it("uses the admin's choice over the application, and never adds departments to a pharmacy", async () => {
    const a = build();
    a.appRepo.findOne.mockResolvedValue(application());
    const r1: any = await a.svc.approve('app-1', 'admin', { ...dto, departments: ['PHARMACY'] });
    expect(r1.departmentsCreated).toEqual(['PHARMACY']);

    const b = build();
    b.appRepo.findOne.mockResolvedValue(application({ facilityType: 'PHARMACY' }));
    const r2: any = await b.svc.approve('app-1', 'admin', { ...dto, facility: { ...dto.facility, facilityType: 'PHARMACY' } });
    expect(b.clinicService.createChildFacility).not.toHaveBeenCalled();
    expect(r2.departmentsCreated).toEqual([]);
  });
});
