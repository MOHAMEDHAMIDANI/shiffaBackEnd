import { Test, TestingModule } from '@nestjs/testing';
import { ClinicStockController } from './clinic_stock.controller';

describe('ClinicStockController', () => {
  let controller: ClinicStockController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ClinicStockController],
    }).compile();

    controller = module.get<ClinicStockController>(ClinicStockController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
