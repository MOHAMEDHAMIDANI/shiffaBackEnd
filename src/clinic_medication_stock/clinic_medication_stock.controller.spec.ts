import { Test, TestingModule } from '@nestjs/testing';
import { ClinicMedicationStockController } from './clinic_medication_stock.controller';

describe('ClinicMedicationStockController', () => {
  let controller: ClinicMedicationStockController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ClinicMedicationStockController],
    }).compile();

    controller = module.get<ClinicMedicationStockController>(ClinicMedicationStockController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
