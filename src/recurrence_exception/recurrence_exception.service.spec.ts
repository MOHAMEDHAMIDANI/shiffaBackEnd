import { Test, TestingModule } from '@nestjs/testing';
import { RecurrenceExceptionService } from './recurrence_exception.service';

describe('RecurrenceExceptionService', () => {
  let service: RecurrenceExceptionService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [RecurrenceExceptionService],
    }).compile();

    service = module.get<RecurrenceExceptionService>(RecurrenceExceptionService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
