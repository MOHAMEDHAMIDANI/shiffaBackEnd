import { findOwnerRoles, isOwnerRole, ownerRoleForFacilityType } from './owner-roles';
import { withDepartmentGroup, PLAN_TIER_DEFAULTS } from 'src/subscription/plan-defaults';
import { SubscriptionPlanTier } from 'src/common/enum/all.enum';

describe('owner roles', () => {
  it('maps facility types to owner roles', () => {
    expect(ownerRoleForFacilityType('LABORATORY')).toBe('LAB_OWNER');
    expect(ownerRoleForFacilityType('HOSPITAL')).toBe('HOSPITAL_OWNER');
    expect(ownerRoleForFacilityType(null)).toBe('CLINIC_OWNER');
    expect(isOwnerRole('RADIOLOGY_OWNER')).toBe(true);
    expect(isOwnerRole('PATIENT')).toBe(false);
  });

  it('reads owner roles from the ownership tables, hospital also counts as clinic owner', async () => {
    const ds: any = { query: jest.fn().mockResolvedValue([{ facility_type: 'HOSPITAL' }, { facility_type: 'LABORATORY' }]) };
    const roles = await findOwnerRoles(ds, 'u1');
    expect([...roles].sort()).toEqual(['CLINIC_OWNER', 'HOSPITAL_OWNER', 'LAB_OWNER']);
    expect(ds.query.mock.calls[0][1]).toEqual(['u1']);
  });

  it('filters by facility when asked', async () => {
    const ds: any = { query: jest.fn().mockResolvedValue([]) };
    const roles = await findOwnerRoles(ds, 'u1', 'c1');
    expect(roles.size).toBe(0);
    expect(ds.query.mock.calls[0][1]).toEqual(['u1', 'c1']);
    expect(ds.query.mock.calls[0][0]).toContain('c.id = $2');
  });
});

describe('withDepartmentGroup', () => {
  const care = { ...PLAN_TIER_DEFAULTS[SubscriptionPlanTier.CLINIC].features };

  it('gives a lab department the LIS pages when the parent plan has none', () => {
    const f = withDepartmentGroup(care, 'LABORATORY');
    expect(f.lis_requests).toBe(true);
    expect(f.lis_results).toBe(true);
    expect(f.patient_management).toBe(care.patient_management);
  });

  it('keeps the parent plan when it already decides the group', () => {
    const custom = { ...care, lis_requests: true, lis_qc: false };
    expect(withDepartmentGroup(custom, 'LABORATORY')).toBe(custom);
  });

  it('leaves non-department types alone', () => {
    expect(withDepartmentGroup(care, 'CLINIC')).toBe(care);
  });
});
