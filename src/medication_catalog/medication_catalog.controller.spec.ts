import { Test, TestingModule } from '@nestjs/testing';
import { MedicationCatalogController } from './medication_catalog.controller';

describe('MedicationCatalogController', () => {
  let controller: MedicationCatalogController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MedicationCatalogController],
    }).compile();

    controller = module.get<MedicationCatalogController>(MedicationCatalogController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
