import { Module } from '@nestjs/common';
import { ClinicOwnerController } from './clinic_owner.controller';
import { ClinicOwnerService } from './clinic_owner.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicOwnerEntity } from './entity/clinic_owner.entity';

@Module({
  imports: [TypeOrmModule.forFeature([ClinicOwnerEntity])],
  controllers: [ClinicOwnerController],
  providers: [ClinicOwnerService],
})
export class ClinicOwnerModule {}
