import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { PatientController } from './patient.controller';
import { PatientService } from './patient.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientEntity } from './entity/patient.entity';
import { patientRepository } from './patient.repository';

@Module({
  imports: [TypeOrmModule.forFeature([PatientEntity]), JwtModule.register({}), ConfigModule],
  controllers: [PatientController],
  providers: [PatientService, patientRepository],
  exports: [PatientService, patientRepository, TypeOrmModule],
})
export class PatientModule {}
