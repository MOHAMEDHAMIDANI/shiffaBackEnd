import { Test, TestingModule } from '@nestjs/testing';
import { EventSeriesController } from './event_series.controller';

describe('EventSeriesController', () => {
  let controller: EventSeriesController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [EventSeriesController],
    }).compile();

    controller = module.get<EventSeriesController>(EventSeriesController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
