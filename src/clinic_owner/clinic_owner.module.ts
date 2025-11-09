import { Module } from '@nestjs/common';
import { ClinicOwnerController } from './clinic_owner.controller';
import { ClinicOwnerService } from './clinic_owner.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicOwnerEntity } from './entity/clinic_owner.entity';
import { ClinicOwnerRepository } from './clinic_owner.repository';
import { UserModule } from 'src/user/user.module';

@Module({
  imports: [TypeOrmModule.forFeature([ClinicOwnerEntity]), UserModule],
  controllers: [ClinicOwnerController],
  providers: [ClinicOwnerService, ClinicOwnerRepository],
  exports: [ClinicOwnerService, ClinicOwnerRepository],
})
export class ClinicOwnerModule { }
