import { PERMISSIONS_KEY as STAFF_KEY } from 'src/common/decorators/permissions.decorator';
import { PERMISSIONS_KEY as ROLE_KEY } from 'src/common/permissions/permissions.decorator';
import { PHARMACY_PERMISSIONS_KEY } from 'src/pharmacy/common/pharmacy-access.guard';

describe('permission metadata keys', () => {
  it('are all distinct so guards never read each other’s metadata', () => {
    const keys = [STAFF_KEY, ROLE_KEY, PHARMACY_PERMISSIONS_KEY];
    expect(new Set(keys).size).toBe(keys.length);
  });
});
