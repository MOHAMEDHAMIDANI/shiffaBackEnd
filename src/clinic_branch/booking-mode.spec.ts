import { allowsAppointments, allowsQueue, resolveBookingMode } from './booking-mode';
import { holdsPermission } from 'src/common/permissions/staff-permission-catalog';

describe('booking mode', () => {
  const ds = (row: any) => ({ query: jest.fn().mockResolvedValue(row ? [row] : []) }) as any;

  it('doctor override wins over the branch, default BOTH', async () => {
    expect(await resolveBookingMode(ds({ branch_mode: 'QUEUE', doctor_mode: 'APPOINTMENTS' }), 'b', 'd')).toBe('APPOINTMENTS');
    expect(await resolveBookingMode(ds({ branch_mode: 'QUEUE', doctor_mode: null }), 'b', 'd')).toBe('QUEUE');
    expect(await resolveBookingMode(ds({ branch_mode: null, doctor_mode: null }), 'b')).toBe('BOTH');
    expect(await resolveBookingMode(ds({ branch_mode: 'nonsense' }), 'b')).toBe('BOTH');
    expect(await resolveBookingMode(ds(null), null)).toBe('BOTH');
  });

  it('what each mode allows', () => {
    expect(allowsAppointments('QUEUE')).toBe(false);
    expect(allowsQueue('APPOINTMENTS')).toBe(false);
    expect(allowsAppointments('BOTH') && allowsQueue('BOTH')).toBe(true);
  });
});

describe('menu permissions', () => {
  it('a split permission is also granted by the broader one it came from', () => {
    expect(holdsPermission(['MANAGE_STAFF'], 'MANAGE_DOCTORS')).toBe(true);
    expect(holdsPermission(['MANAGE_SETTINGS'], 'LAB_CATALOG')).toBe(true);
    expect(holdsPermission(['MANAGE_LAB_ORDERS'], 'LAB_QUALITY')).toBe(false);
    expect(holdsPermission(['LAB_QUALITY'], 'LAB_QUALITY')).toBe(true);
    expect(holdsPermission([], 'MANAGE_DOCTORS')).toBe(false);
  });
});
