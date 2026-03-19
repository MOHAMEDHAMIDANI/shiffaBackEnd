import { Module, forwardRef } from '@nestjs/common';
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
import { ClinicStaffModule } from 'src/clinic_staff/clinic_staff.module';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { SupabaseService } from 'src/supabase/supabase.service';
import { SearchModule } from 'src/search/search.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ClinicEntity,
      ClinicBranchEntity,
      ClinicOwnerEntity,
      DoctorBranchAssociationEntity,
    ]),
    JwtModule,
    forwardRef(() => ClinicBranchModule),
    forwardRef(() => ClinicOwnerModule),
    forwardRef(() => ClinicStaffModule),
    forwardRef(() => SearchModule),
  ],
  controllers: [ClinicController],
  providers: [ClinicService, ClinicRepository , SupabaseService],
  exports: [ClinicRepository],
})
export class ClinicModule {}
