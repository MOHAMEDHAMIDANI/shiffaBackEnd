import { Test, TestingModule } from '@nestjs/testing';
import { RecurrencePatternService } from './recurrence_pattern.service';

describe('RecurrencePatternService', () => {
  let service: RecurrencePatternService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [RecurrencePatternService],
    }).compile();

    service = module.get<RecurrencePatternService>(RecurrencePatternService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
