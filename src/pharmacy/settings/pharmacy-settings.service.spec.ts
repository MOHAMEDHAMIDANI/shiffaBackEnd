import { ForbiddenException } from '@nestjs/common';
import { staff_permission } from 'src/common/enum/all.enum';
import { PharmacySettingsService } from './pharmacy-settings.service';
import { PharmacyContext } from '../common/pharmacy-access.guard';

describe('PharmacySettingsService.update permissions', () => {
  const row: any = { clinicId: 'c1', shpAmount: 0, deliveryEnabled: false };
  const repo: any = {
    findOne: jest.fn(async () => ({ ...row })),
    save: jest.fn(async (e) => e),
  };
  const service = new PharmacySettingsService(repo);
  const ctx = (perms: staff_permission[], isOwner = false): PharmacyContext => ({
    clinicId: 'c1',
    userId: 'u1',
    isOwner,
    permissions: new Set(perms),
    branchId: null,
    branchCount: 1,
    role: 'PHARMACIST',
  });

  it('owner can change anything', async () => {
    await expect(
      service.update(ctx([], true), { shpAmount: 30, deliveryEnabled: true }),
    ).resolves.toMatchObject({ shpAmount: 30, deliveryEnabled: true });
  });

  it('pricing fields need PHARMACY_PRICING', async () => {
    await expect(service.update(ctx([]), { shpAmount: 30 })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.update(ctx([staff_permission.PHARMACY_PRICING]), { shpAmount: 30 }),
    ).resolves.toMatchObject({ shpAmount: 30 });
  });

  it('PHARMACY_PRICING alone cannot change non-pricing settings', async () => {
    await expect(
      service.update(ctx([staff_permission.PHARMACY_PRICING]), { shpAmount: 30, deliveryEnabled: true }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('non-pricing fields need MANAGE_SETTINGS', async () => {
    await expect(
      service.update(ctx([staff_permission.MANAGE_SETTINGS]), { deliveryEnabled: true }),
    ).resolves.toMatchObject({ deliveryEnabled: true });
  });
});
