import { Controller, Get } from '@nestjs/common';
import { Public } from '../common/decorators/public.decorator';
import { SpecialtyRegistryService } from './specialty-registry.service';

/**
 * Exposes the specialty registry over REST.
 * The frontend calls GET /specialty/registry to discover which
 * specialties have dedicated pages and their slugs.
 */
@Controller('specialty')
export class SpecialtyController {
  constructor(
    private readonly registryService: SpecialtyRegistryService,
  ) {}

  /**
   * Returns the list of specialties with dedicated pages.
   * Public because the frontend needs it before full auth context.
   */
  @Get('registry')
  @Public()
  getRegistry() {
    return {
      specialties: this.registryService.getAllDedicatedSpecialties(),
    };
  }
}
