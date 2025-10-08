import { Test, TestingModule } from '@nestjs/testing';
import { EventSeriesRecurrenceController } from './event_series_recurrence.controller';

describe('EventSeriesRecurrenceController', () => {
  let controller: EventSeriesRecurrenceController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [EventSeriesRecurrenceController],
    }).compile();

    controller = module.get<EventSeriesRecurrenceController>(EventSeriesRecurrenceController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
