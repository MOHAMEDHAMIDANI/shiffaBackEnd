import { Module } from '@nestjs/common';
import { ClinicController } from './clinic.controller';
import { ClinicService } from './clinic.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicEntity } from './entity/clinic.entity';
import { ClinicRepository } from './clinic.repository';

@Module({
  imports: [TypeOrmModule.forFeature([ClinicEntity])],
  controllers: [ClinicController],
  providers: [ClinicService, ClinicRepository],
  exports: [ClinicService, ClinicRepository]
})
export class ClinicModule {}
