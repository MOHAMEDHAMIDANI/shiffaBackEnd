import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicController } from './clinic.controller';
import { ClinicService } from './clinic.service';
import { ClinicEntity } from './entity/clinic.entity';
import { ClinicRepository } from './clinic.repository';
import { JwtModule } from '@nestjs/jwt';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { ClinicBranchModule } from 'src/clinic_branch/clinic_branch.module';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { ClinicOwnerModule } from 'src/clinic_owner/clinic_owner.module';

@Module({
  imports: [TypeOrmModule.forFeature([ClinicEntity , ClinicBranchEntity , ClinicOwnerEntity]) , JwtModule , ClinicBranchModule , ClinicOwnerModule],
  controllers: [ClinicController],
  providers: [ClinicService, ClinicRepository],
  exports: [ClinicRepository],
})
export class ClinicModule {}
