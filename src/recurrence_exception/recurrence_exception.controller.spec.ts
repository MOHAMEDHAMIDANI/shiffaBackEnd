import { Test, TestingModule } from '@nestjs/testing';
import { RecurrenceExceptionController } from './recurrence_exception.controller';

describe('RecurrenceExceptionController', () => {
  let controller: RecurrenceExceptionController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RecurrenceExceptionController],
    }).compile();

    controller = module.get<RecurrenceExceptionController>(RecurrenceExceptionController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
