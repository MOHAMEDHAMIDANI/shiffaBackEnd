import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { MedicalCatalogController } from './medical_catalog.controller';
import { MedicalCatalogService } from './medical_catalog.service';
import { MedicalCatalogRepository } from './medical_catalog.repository';
import { MedicalCatalogEntity } from './entity/medical_catalog.entity';
import { ClinicCatalogItemEntity } from './entity/clinic_catalog_item.entity';
import { ClinicMemberModule } from 'src/clinic_member/clinic_member.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      MedicalCatalogEntity,
      ClinicCatalogItemEntity,
    ]),
    JwtModule.register({}),
    ClinicMemberModule,
  ],
  controllers: [MedicalCatalogController],
  providers: [MedicalCatalogService, MedicalCatalogRepository],
  exports: [MedicalCatalogService, MedicalCatalogRepository],
})
export class MedicalCatalogModule {}
