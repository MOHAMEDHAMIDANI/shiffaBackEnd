import { Module } from '@nestjs/common';
import { EventSeriesController } from './event_series.controller';
import { EventSeriesService } from './event_series.service';

@Module({
  controllers: [EventSeriesController],
  providers: [EventSeriesService]
})
export class EventSeriesModule {}
