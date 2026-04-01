import { Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { SearchService } from './search.service';
import { SearchDto } from './dto/search.dto';
import { SearchIndexerService } from './search.indexer.service';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { Public } from 'src/common/decorators';

@Controller('search')
export class SearchController {
  constructor(
    private readonly searchService: SearchService,
    private readonly searchIndexerService: SearchIndexerService,
  ) { }
  @Public()
  @Get()
  async search(@Query() query: SearchDto) {
    return this.searchService.search(query);
  }

  @Post('reindex')
  @Public()
  // @UseGuards(RolesGuard)
  // @Roles(role_type.ADMIN)
  async reindex() {
    return this.searchIndexerService.reindexAll();
  }
}
