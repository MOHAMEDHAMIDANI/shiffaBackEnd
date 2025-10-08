import { EntityRepository, Repository } from 'typeorm';
import { EventSeriesEntity } from './entity/event_series.entity';

@EntityRepository(EventSeriesEntity)
export class EventSeriesRepository extends Repository<EventSeriesEntity> {}
