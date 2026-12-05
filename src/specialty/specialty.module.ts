import { Global, Module } from '@nestjs/common';
import { SpecialtyController } from './specialty.controller';
import { SpecialtyCatalogService } from './catalog/specialty-catalog.service';
import { DentalModule } from './dental/dental.module';
import { SpecialtyRecordsModule } from './records/specialty-records.module';

/**
 * Specialty catalog + specialty clinical modules (dental today; the shared
 * specialty-record engine and the other specialties come next).
 *
 * Global so any module can inject SpecialtyCatalogService; plain code can
 * also import the pure helpers (resolveSpecialty, specialtyLabel…) directly.
 */
@Global()
@Module({
  imports: [DentalModule, SpecialtyRecordsModule],
  controllers: [SpecialtyController],
  providers: [SpecialtyCatalogService],
  // SpecialtyRecordsModule re-exported: the visit report PDF prints the visit's records.
  exports: [SpecialtyCatalogService, SpecialtyRecordsModule],
})
export class SpecialtyModule {}
