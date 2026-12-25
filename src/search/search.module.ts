import { OfferSearchService } from './offer-search.service';
import { DirectoryService } from './directory/directory.service';
import { PublicStatsController } from './public-stats.controller';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { SearchController } from './search.controller';
import { SearchService } from './search.service';
import { SearchEntity } from './entity/search.entity';
import { SearchRepository } from './search.repository';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { SearchIndexerService } from './search.indexer.service';
import { SearchIndexerListener } from './search.indexer.listener';
import { DoctorBranchAssociationModule } from 'src/doctor-branch-association/doctor-branch-association.module';
import { ClinicModule } from 'src/clinic/clinic.module';
import { ClinicBranchModule } from 'src/clinic_branch/clinic_branch.module';
import { DoctorModule } from 'src/doctor/doctor.module';

import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { ClinicMedicationStockEntity } from 'src/clinic_medication_stock/entity/clinic_medication_stock.entity';

@Module({
  imports: [
    ConfigModule,
    TypeOrmModule.forFeature([
      SearchEntity,
      ClinicEntity,
      ClinicBranchEntity,
      DoctorEntity,
      DoctorBranchAssociationEntity,
      ClinicMedicationStockEntity,
    ]),
    DoctorBranchAssociationModule,
    forwardRef(() => ClinicModule),
    forwardRef(() => ClinicBranchModule),
    forwardRef(() => DoctorModule),
  ],
  controllers: [SearchController, PublicStatsController],
  providers: [
    OfferSearchService,
    DirectoryService,
    SearchService,
    SearchRepository,
    SearchIndexerService,
    SearchIndexerListener,
  ],
  exports: [SearchService, SearchRepository, SearchIndexerService],
})
export class SearchModule {}
