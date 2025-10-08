import { EntityRepository, Repository } from 'typeorm';
import { RecurrenceExceptionEntity } from './entity/recurrence_exception.entity';

@EntityRepository(RecurrenceExceptionEntity)
export class RecurrenceExceptionRepository extends Repository<RecurrenceExceptionEntity> {}
