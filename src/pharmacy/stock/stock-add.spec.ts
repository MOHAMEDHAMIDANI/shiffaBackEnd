import { BadRequestException } from '@nestjs/common';
import { StockService } from './stock.service';
import { MovementSourceType, MovementType } from './entity/pharmacy-stock-movement.entity';

/**
 * A pharmacy that already has boxes on its shelves enters them without a
 * supplier order: a new lot, booked as OPENING_BALANCE.
 */
describe('StockService.addStock (stock without a supplier order)', () => {
  const ctx: any = { clinicId: 'ph1', userId: 'u1', branchId: 'b1' };
  function setup(product: any) {
    const calls: any[] = [];
    const tx: any = { manager: { findOne: jest.fn(async () => product) } };
    const ledger: any = {
      transaction: jest.fn(async (fn: any) => fn(tx)),
      in: jest.fn(async (_tx: any, args: any) => {
        calls.push(args);
        return { id: 'lot1', ...args.newLot };
      }),
    };
    const service = new StockService({} as any, ledger, {} as any);
    return { service, calls };
  }

  it('creates a lot with batch, expiry and quantity as an opening balance', async () => {
    const { service, calls } = setup({ id: 'p1', averageCost: 120, purchasePriceHT: 100 });
    await service.addStock(ctx, { productId: 'p1', qty: 30, batchNumber: ' B-77 ', expiryDate: '2027-06-30' });
    expect(calls[0]).toMatchObject({
      type: MovementType.OPENING_BALANCE,
      source: { type: MovementSourceType.MANUAL },
      productId: 'p1',
      qty: 30,
      unitCost: 120, // product cost when no price is given
      newLot: { batchNumber: 'B-77', expiryDate: '2027-06-30', purchasePrice: 120, branchId: 'b1' },
    });
  });

  it('uses the price typed at the counter when given', async () => {
    const { service, calls } = setup({ id: 'p1', averageCost: 0, purchasePriceHT: 0 });
    await service.addStock(ctx, { productId: 'p1', qty: 5, purchasePrice: 250 });
    expect(calls[0].unitCost).toBe(250);
  });

  it('refuses a product of another pharmacy', async () => {
    const { service } = setup(null);
    await expect(service.addStock(ctx, { productId: 'x', qty: 1 })).rejects.toBeInstanceOf(BadRequestException);
  });
});
