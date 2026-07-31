import { Module } from '@nestjs/common';
import { ClinicOwnerController } from './clinic_owner.controller';
import { ClinicOwnerService } from './clinic_owner.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicOwnerEntity } from './entity/clinic_owner.entity';
import { FacilityOwnershipEntity } from './entity/facility_ownership.entity';
import { ClinicOwnerRepository } from './clinic_owner.repository';
import { forwardRef } from '@nestjs/common';
import { ClinicModule } from 'src/clinic/clinic.module';
import { UserModule } from 'src/user/user.module';
import { ClinicStaffModule } from 'src/clinic_staff/clinic_staff.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([ClinicOwnerEntity, FacilityOwnershipEntity]),
    forwardRef(() => UserModule),
    forwardRef(() => ClinicStaffModule),
    forwardRef(() => ClinicModule),
  ],
  controllers: [ClinicOwnerController],
  providers: [ClinicOwnerService, ClinicOwnerRepository],
  exports: [ClinicOwnerService, ClinicOwnerRepository],
})
export class ClinicOwnerModule {}
