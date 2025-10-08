import { Test, TestingModule } from '@nestjs/testing';
import { ClinicStockService } from './clinic_stock.service';

describe('ClinicStockService', () => {
  let service: ClinicStockService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [ClinicStockService],
    }).compile();

    service = module.get<ClinicStockService>(ClinicStockService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
