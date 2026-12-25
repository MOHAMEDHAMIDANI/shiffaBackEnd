import { Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { SearchService } from './search.service';
import { SearchDto } from './dto/search.dto';
import { SearchDoctorsDto } from './dto/search-doctors.dto';
import { SearchIndexerService } from './search.indexer.service';
import { OfferSearchService } from './offer-search.service';
import { DirectoryService } from './directory/directory.service';
import { DirectorySearchDto, DirectorySuggestDto } from './directory/directory.dto';
import { Throttle } from '@nestjs/throttler';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { Public } from 'src/common/decorators';

@Controller('search')
export class SearchController {
  constructor(
    private readonly searchService: SearchService,
    private readonly searchIndexerService: SearchIndexerService,
    private readonly offers: OfferSearchService,
    private readonly directory: DirectoryService,
  ) {}

  /** While typing: specialties, doctors, facilities, tests / exams and medicines. */
  @Public()
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Get('suggest')
  suggest(@Query() query: DirectorySuggestDto) {
    return this.directory.suggest(query.q, query.wilaya);
  }

  /** Results page: every kind together, with filters and counts. */
  @Public()
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  @Get('directory')
  searchDirectory(@Query() query: DirectorySearchDto) {
    return this.directory.results(query);
  }

  /** Labs by name or by a test / panel they offer (with price). */
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get('labs')
  async searchLabs(@Query('q') q?: string, @Query('wilaya') wilaya?: string, @Query('latitude') latitude?: string, @Query('longitude') longitude?: string) {
    return this.offers.labs({ q, wilaya, latitude: latitude ? Number(latitude) : undefined, longitude: longitude ? Number(longitude) : undefined });
  }

  /** One lab's public catalog (its landing page). */
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get('labs/:clinicId/catalog')
  async labCatalog(@Param('clinicId', new ParseUUIDPipe()) clinicId: string) {
    return this.offers.labCatalog(clinicId);
  }

  /** Imaging centers by name or by an exam they do (with price). */
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get('radiology')
  async searchRadiology(@Query('q') q?: string, @Query('wilaya') wilaya?: string, @Query('latitude') latitude?: string, @Query('longitude') longitude?: string) {
    return this.offers.radiology({ q, wilaya, latitude: latitude ? Number(latitude) : undefined, longitude: longitude ? Number(longitude) : undefined });
  }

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
