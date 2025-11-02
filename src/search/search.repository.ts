import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SearchEntity } from './entity/search.entity';

@Injectable()
export class SearchRepository  {
    constructor(
        @InjectRepository(SearchEntity)
        private readonly searchRepository: Repository<SearchEntity>,
    ) {}
}
