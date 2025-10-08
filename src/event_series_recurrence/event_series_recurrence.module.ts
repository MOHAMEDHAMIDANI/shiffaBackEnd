import { Module } from '@nestjs/common';
import { EventSeriesRecurrenceController } from './event_series_recurrence.controller';
import { EventSeriesRecurrenceService } from './event_series_recurrence.service';

@Module({
  controllers: [EventSeriesRecurrenceController],
  providers: [EventSeriesRecurrenceService]
})
export class EventSeriesRecurrenceModule {}
