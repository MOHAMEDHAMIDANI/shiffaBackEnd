import { Test, TestingModule } from '@nestjs/testing';
import { MedicationCatalogService } from './medication_catalog.service';

describe('MedicationCatalogService', () => {
  let service: MedicationCatalogService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [MedicationCatalogService],
    }).compile();

    service = module.get<MedicationCatalogService>(MedicationCatalogService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
