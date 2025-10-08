import { Test, TestingModule } from '@nestjs/testing';
import { EventSeriesRecurrenceService } from './event_series_recurrence.service';

describe('EventSeriesRecurrenceService', () => {
  let service: EventSeriesRecurrenceService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [EventSeriesRecurrenceService],
    }).compile();

    service = module.get<EventSeriesRecurrenceService>(EventSeriesRecurrenceService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
