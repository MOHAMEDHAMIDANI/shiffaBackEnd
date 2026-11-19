import { Module } from '@nestjs/common';
import { PatientResolverService } from './patient-resolver.service';
import { PatientAccessService } from './patient-access.service';

/**
 * Standalone (DataSource only) so the queue, appointment and booking modules
 * can use it without importing PatientModule (avoids circular imports).
 */
@Module({
  providers: [PatientResolverService, PatientAccessService],
  exports: [PatientResolverService, PatientAccessService],
})
export class PatientResolverModule {}
