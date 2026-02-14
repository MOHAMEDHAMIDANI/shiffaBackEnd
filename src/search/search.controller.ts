import { Controller, Get, Post, Query } from '@nestjs/common';
import { SearchService } from './search.service';
import { SearchDto } from './dto/search.dto';
import { SearchIndexerService } from './search.indexer.service';

@Controller('search')
export class SearchController {
	constructor(
		private readonly searchService: SearchService,
		private readonly searchIndexerService: SearchIndexerService,
	) {}

	@Get()
	async search(@Query() query: SearchDto) {
		return this.searchService.search(query);
	}

	@Post('reindex')
	async reindex() {
		return this.searchIndexerService.reindexAll();
	}
}
