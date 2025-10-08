import { Test, TestingModule } from '@nestjs/testing';
import { ClinicMedicationStockService } from './clinic_medication_stock.service';

describe('ClinicMedicationStockService', () => {
  let service: ClinicMedicationStockService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ClinicMedicationStockService],
    }).compile();

    service = module.get<ClinicMedicationStockService>(ClinicMedicationStockService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
