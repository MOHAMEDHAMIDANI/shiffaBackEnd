import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { SpecialtyCatalogService } from './catalog/specialty-catalog.service';

/**
 * The specialty catalog over REST. Public: signup, doctor search and the
 * mobile app need it before (or without) a session.
 */
@Controller('specialty')
export class SpecialtyController {
  constructor(private readonly catalog: SpecialtyCatalogService) {}

  /** Every specialty with labels (fr/en/ar), group, parent and modules. */
  @Get('catalog')
  @Public()
  @Header('Cache-Control', 'public, max-age=3600')
  getCatalog() {
    return this.catalog.catalog();
  }
}
