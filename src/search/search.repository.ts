import { EntityRepository, Repository } from 'typeorm';
import { SearchEntity } from './entity/search.entity';

@EntityRepository(SearchEntity)
export class SearchRepository extends Repository<SearchEntity> {}
