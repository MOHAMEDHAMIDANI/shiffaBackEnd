import { ClinicStockService } from '../clinic_stock.service';
import { stock_movement_type, stock_status } from 'src/common/enum/all.enum';

describe('ClinicStockService', () => {
  it('should subtract quantity and persist the movement metadata for a withdrawal', async () => {
    const repository = {
      findOne: jest.fn().mockResolvedValue({
        id: 'stock-1',
        clinicId: 'clinic-1',
        branchId: 'branch-1',
        itemName: 'Gloves',
        quantity: 12,
        threshold: 5,
        unit: 'box',
        status: stock_status.IN_STOCK,
      }),
      update: jest.fn().mockResolvedValue({
        id: 'stock-1',
        clinicId: 'clinic-1',
        branchId: 'branch-1',
        itemName: 'Gloves',
        quantity: 8,
        threshold: 5,
        unit: 'box',
        status: stock_status.IN_STOCK,
      }),
      createMovement: jest.fn().mockResolvedValue({
        id: 'movement-1',
        itemId: 'stock-1',
        type: stock_movement_type.WITHDRAW,
        quantity: 4,
        userId: 'user-1',
        recipientUserId: 'user-2',
      }),
      findClinicWithOwner: jest.fn(),
    } as any;

    const service = new ClinicStockService(repository, {
      emit: jest.fn(),
    } as any);

    const result = await service.applyMovement({
      itemId: 'stock-1',
      itemType: 'SUPPLY',
      quantity: 4,
      type: stock_movement_type.WITHDRAW,
      userId: 'user-1',
      recipientUserId: 'user-2',
      reason: 'PATIENT_TREATMENT',
      notes: 'Used during consultation',
    });

    expect(result.quantity).toBe(8);
    expect(repository.createMovement).toHaveBeenCalledWith(
      expect.objectContaining({
        itemId: 'stock-1',
        type: stock_movement_type.WITHDRAW,
        userId: 'user-1',
        recipientUserId: 'user-2',
      }),
    );
  });
});
