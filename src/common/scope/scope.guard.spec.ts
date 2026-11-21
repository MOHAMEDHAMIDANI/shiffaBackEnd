import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ScopeGuard } from './scope.guard';
import { SCOPE_KEY, ScopeRule } from './scope.decorator';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

function ctx(rules: ScopeRule[] | undefined, req: any) {
  const handler = () => undefined;
  if (rules) Reflect.defineMetadata(SCOPE_KEY, rules, handler);
  return {
    getType: () => 'http',
    getHandler: () => handler,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req }),
  } as any;
}

describe('ScopeGuard', () => {
  const access = {
    isPlatformAdmin: (u: any) => u.role === 'ADMIN',
    canAccessClinic: jest.fn(async (_u: any, id: string) => id === A),
    canManageClinic: jest.fn(async () => false),
    canReadPatient: jest.fn(async () => true),
    getDoctorLinks: jest.fn(async () => ({ userId: 'doc-user', clinicIds: [B] })),
  } as any;
  const resolver = {
    facilityOf: jest.fn(async (_k: string, id: string) => id),
    ownerUsersOf: jest.fn(async () => [] as string[]),
  } as any;
  const guard = new ScopeGuard(new Reflector(), resolver, access);
  const user = { sub: 'u1', role: 'RECEPTIONIST' };

  it('ignores routes without @Scope', async () => {
    await expect(guard.canActivate(ctx(undefined, { user }))).resolves.toBe(true);
  });

  it('allows a member of the facility and rejects another facility', async () => {
    await expect(guard.canActivate(ctx([{ kind: 'clinic' }], { user, params: { clinicId: A } }))).resolves.toBe(true);
    await expect(guard.canActivate(ctx([{ kind: 'clinic' }], { user, params: { clinicId: B } }))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('denies a missing id unless the rule is optional', async () => {
    await expect(guard.canActivate(ctx([{ kind: 'clinic' }], { user, params: {} }))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      guard.canActivate(ctx([{ kind: 'clinic', in: 'query', key: 'branchId', optional: true }], { user, query: {} })),
    ).resolves.toBe(true);
  });

  it('requires manage rights for level manage', async () => {
    await expect(
      guard.canActivate(ctx([{ kind: 'clinic', level: 'manage' }], { user, params: { clinicId: A } })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets the owner of a resource through (own appointment / ticket)', async () => {
    resolver.ownerUsersOf.mockResolvedValueOnce(['u1']);
    resolver.facilityOf.mockResolvedValueOnce(B);
    await expect(guard.canActivate(ctx([{ kind: 'queue_ticket' }], { user, params: { id: A } }))).resolves.toBe(true);
  });

  it('platform admins pass', async () => {
    await expect(
      guard.canActivate(ctx([{ kind: 'clinic' }], { user: { sub: 'a', role: 'ADMIN' }, params: { clinicId: B } })),
    ).resolves.toBe(true);
  });

  it('verifies a header/query facility override when the token has none', async () => {
    const rule: ScopeRule[] = [{ kind: 'clinic', in: 'context' }];
    await expect(guard.canActivate(ctx(rule, { user, headers: { 'x-clinic-id': B }, query: {} }))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard.canActivate(ctx(rule, { user, headers: { 'x-clinic-id': A }, query: {} }))).resolves.toBe(true);
    // token context is trusted as-is
    await expect(
      guard.canActivate(ctx(rule, { user: { ...user, activeFacilityId: B }, headers: { 'x-clinic-id': B }, query: {} })),
    ).resolves.toBe(true);
  });

  it('doctor rule: the doctor themself or a manager of their facility', async () => {
    const rule: ScopeRule[] = [{ kind: 'doctor', key: 'doctorId' }];
    await expect(
      guard.canActivate(ctx(rule, { user: { sub: 'doc-user', role: 'DOCTOR' }, params: { doctorId: A } })),
    ).resolves.toBe(true);
    await expect(guard.canActivate(ctx(rule, { user, params: { doctorId: A } }))).rejects.toBeInstanceOf(ForbiddenException);
  });
});
