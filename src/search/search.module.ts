import { Module, forwardRef } from '@nestjs/common';
import { Client } from '@elastic/elasticsearch';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { SearchController } from './search.controller';
import { ELASTIC_CLIENT, SearchService } from './search.service';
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

@Module({
  imports: [
    ConfigModule,
    JwtModule.register({}),
    TypeOrmModule.forFeature([
      SearchEntity,
      ClinicEntity,
      ClinicBranchEntity,
      DoctorEntity,
      DoctorBranchAssociationEntity,
    ]),
    DoctorBranchAssociationModule,
    forwardRef(() => ClinicModule),
    forwardRef(() => ClinicBranchModule),
    forwardRef(() => DoctorModule),
  ],
  controllers: [SearchController],
  providers: [
    SearchService,
    SearchRepository,
    SearchIndexerService,
    SearchIndexerListener,
    {
      provide: ELASTIC_CLIENT,
      useFactory: (configService: ConfigService) =>
        new Client({
          node: configService.get<string>('ELASTICSEARCH_NODE', 'http://localhost:9200'),
        }),
      inject: [ConfigService],
    },
  ],
  exports: [SearchService, SearchRepository, SearchIndexerService],
})
export class SearchModule { }
