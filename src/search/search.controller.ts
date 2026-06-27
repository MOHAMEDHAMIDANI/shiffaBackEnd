import { Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { SearchService } from './search.service';
import { SearchDto } from './dto/search.dto';
import { SearchDoctorsDto } from './dto/search-doctors.dto';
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
  ) {}

  @Public()
  @Get('doctors')
  async searchDoctors(@Query() query: SearchDoctorsDto) {
    return this.searchService.searchDoctorsOnly(query);
  }

  @Public()
  @Get()
  async search(@Query() query: SearchDto) {
    return this.searchService.search(query);
  }

  @Public()
  @Get('pharmacy-stock')
  async searchPharmacyStock(
    @Query('medications') medications: string,
    @Query('latitude') latitude?: string,
    @Query('longitude') longitude?: string,
    @Query('radiusKm') radiusKm?: string,
  ) {
    const names =
      medications
        ?.split(',')
        .map((n) => n.trim())
        .filter(Boolean) || [];
    const lat = latitude ? Number(latitude) : undefined;
    const lng = longitude ? Number(longitude) : undefined;
    const radius = radiusKm ? Number(radiusKm) : undefined;
    return this.searchService.searchPharmacyByMedications(
      names,
      lat,
      lng,
      radius,
    );
  }

  @Post('reindex')
  @UseGuards(RolesGuard)
  @Roles(role_type.ADMIN)
  async reindex() {
    return this.searchIndexerService.reindexAll();
  }
}
