import { Module } from '@nestjs/common';
import { Client } from '@elastic/elasticsearch';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SearchController } from './search.controller';
import { ELASTIC_CLIENT, SearchService } from './search.service';
import { SearchEntity } from './entity/search.entity';
import { SearchRepository } from './search.repository';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicRepository } from 'src/clinic/clinic.repository';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import { SearchIndexerService } from './search.indexer.service';
import { SearchIndexerListener } from './search.indexer.listener';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      SearchEntity,
      ClinicEntity,
      ClinicBranchEntity,
      DoctorEntity,
    ]),
  ],
  controllers: [SearchController],
  providers: [
    SearchService,
    SearchRepository,
    ClinicRepository,
    ClinicBranchRepository,
    DoctorRepository,
    SearchIndexerService,
    SearchIndexerListener,
    {
      provide: ELASTIC_CLIENT,
      useFactory: () =>
        new Client({
          node: process.env.ELASTICSEARCH_NODE || 'http://localhost:9200',
        }),
    },
  ],
  exports: [SearchService, SearchRepository, SearchIndexerService],
})
export class SearchModule {}
