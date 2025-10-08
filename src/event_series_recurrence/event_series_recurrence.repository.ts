import { EntityRepository, Repository } from 'typeorm';
import { EventSeriesRecurrenceEntity } from './entity/event_series_recurrence.entity';

@EntityRepository(EventSeriesRecurrenceEntity)
export class EventSeriesRecurrenceRepository extends Repository<EventSeriesRecurrenceEntity> {}
