import { HttpException } from '@nestjs/common';
import { SubscriptionGuard } from './subscription.guard';

const active = { status: 'ACTIVE', endDate: new Date(Date.now() + 86400000 * 30), gracePeriodDays: 7, plan: { features: {} } };
const expired = { status: 'EXPIRED', endDate: new Date(Date.now() - 86400000 * 60), gracePeriodDays: 7, plan: { features: {} } };

function ctx(req: any) {
  return {
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => req }),
  } as any;
}

describe('SubscriptionGuard: which facility pays', () => {
  const reflector = { getAllAndOverride: () => false } as any;

  it('ignores a facility id the caller does not work for (no borrowing another plan)', async () => {
    const lifecycle = {
      // the named facility is active; the caller's own facility is expired
      resolveClinicIdAndSubscription: jest.fn(async (clinicId: string | null) =>
        clinicId === 'other' ? { clinicId: 'other', subscription: active } : { clinicId: 'mine', subscription: expired },
      ),
      resolveEffectivePlan: jest.fn(async () => null),
    } as any;
    const access = { canAccessClinic: jest.fn(async (_u: any, id: string) => id === 'mine') } as any;
    const guard = new SubscriptionGuard(lifecycle, reflector, access);
    const req = { user: { sub: 'u1', role: 'CLINIC_OWNER', activeRole: 'CLINIC_OWNER' }, query: { clinicId: 'other' } };
    await expect(guard.canActivate(ctx(req))).rejects.toBeInstanceOf(HttpException);
    expect(req).toMatchObject({ clinicId: 'mine' });
  });

  it('keeps a facility id the caller works for', async () => {
    const lifecycle = {
      resolveClinicIdAndSubscription: jest.fn(async (clinicId: string | null) => ({ clinicId: clinicId ?? 'mine', subscription: active })),
      resolveEffectivePlan: jest.fn(async () => null),
    } as any;
    const access = { canAccessClinic: jest.fn(async () => true) } as any;
    const guard = new SubscriptionGuard(lifecycle, reflector, access);
    const req: any = { user: { sub: 'u1', role: 'CLINIC_OWNER' }, params: { clinicId: 'dept' } };
    await expect(guard.canActivate(ctx(req))).resolves.toBe(true);
    expect(req.clinicId).toBe('dept');
  });

  it('checks staff working on a USER account (active role), not only the account role', async () => {
    const lifecycle = {
      resolveClinicIdAndSubscription: jest.fn(async () => ({ clinicId: 'mine', subscription: expired })),
      resolveEffectivePlan: jest.fn(async () => null),
    } as any;
    const guard = new SubscriptionGuard(lifecycle, reflector, { canAccessClinic: async () => true } as any);
    const req = { user: { sub: 'u2', role: 'USER', activeRole: 'RECEPTIONIST', activeFacilityId: 'mine' } };
    await expect(guard.canActivate(ctx(req))).rejects.toBeInstanceOf(HttpException);
  });

  it('never blocks a patient', async () => {
    const lifecycle = {
      resolveClinicIdAndSubscription: jest.fn(async () => ({ clinicId: 'c', subscription: expired })),
      resolveEffectivePlan: jest.fn(async () => null),
    } as any;
    const guard = new SubscriptionGuard(lifecycle, reflector, { canAccessClinic: async () => false } as any);
    await expect(guard.canActivate(ctx({ user: { sub: 'p', role: 'PATIENT' } }))).resolves.toBe(true);
  });
});
