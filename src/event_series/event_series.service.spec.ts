import { Test, TestingModule } from '@nestjs/testing';
import { EventSeriesService } from './event_series.service';

describe('EventSeriesService', () => {
  let service: EventSeriesService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [EventSeriesService],
    }).compile();

    service = module.get<EventSeriesService>(EventSeriesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
