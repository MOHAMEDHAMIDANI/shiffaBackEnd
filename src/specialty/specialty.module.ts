import { Module } from '@nestjs/common';
import { SpecialtyController } from './specialty.controller';
import { SpecialtyRegistryService } from './specialty-registry.service';
import { DentalModule } from './dental/dental.module';

/**
 * Master specialty module.
 * 
 * Imports all specialty sub-modules (dental, cardiology, etc.).
 * When adding a new specialty, import its module here.
 * 
 * The SpecialtyRegistryService is exported so other modules
 * (e.g. doctor, visit) can check if a specialty has a dedicated page.
 */
@Module({
  imports: [
    DentalModule,
    // Future: CardioModule, NeurologyModule, etc.
  ],
  controllers: [SpecialtyController],
  providers: [SpecialtyRegistryService],
  exports: [SpecialtyRegistryService],
})
export class SpecialtyModule {}
