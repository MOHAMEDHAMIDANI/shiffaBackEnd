import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicController } from './clinic.controller';
import { ClinicService } from './clinic.service';
import { ClinicEntity } from './entity/clinic.entity';
import { ClinicRepository } from './clinic.repository';

@Module({
  imports: [TypeOrmModule.forFeature([ClinicEntity], 'globalDB')],
  controllers: [ClinicController],
  providers: [ClinicService, ClinicRepository],
})
export class ClinicModule {}
