import { Test, TestingModule } from '@nestjs/testing';
import { RecurrencePatternController } from './recurrence_pattern.controller';

describe('RecurrencePatternController', () => {
  let controller: RecurrencePatternController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RecurrencePatternController],
    }).compile();

    controller = module.get<RecurrencePatternController>(RecurrencePatternController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
