import { Test, TestingModule } from '@nestjs/testing';
import { PrescriptionHistoryController } from './prescription_history.controller';

describe('PrescriptionHistoryController', () => {
  let controller: PrescriptionHistoryController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PrescriptionHistoryController],
    }).compile();

    controller = module.get<PrescriptionHistoryController>(PrescriptionHistoryController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
