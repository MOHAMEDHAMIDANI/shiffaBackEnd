import { Test, TestingModule } from '@nestjs/testing';
import { PrescriptionHistoryService } from './prescription_history.service';

describe('PrescriptionHistoryService', () => {
  let service: PrescriptionHistoryService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PrescriptionHistoryService],
    }).compile();

    service = module.get<PrescriptionHistoryService>(PrescriptionHistoryService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
