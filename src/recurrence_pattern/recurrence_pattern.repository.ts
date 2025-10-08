import { EntityRepository, Repository } from 'typeorm';
import { RecurrencePatternEntity } from './entity/recurrence_pattern.entity';

@EntityRepository(RecurrencePatternEntity)
export class RecurrencePatternRepository extends Repository<RecurrencePatternEntity> {}
