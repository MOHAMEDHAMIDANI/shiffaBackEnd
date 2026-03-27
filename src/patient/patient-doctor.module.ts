import { Module } from '@nestjs/common';
import { PatientDoctorController } from './patient-doctor.controller';
import { PatientDoctorService } from './patient-doctor.service';
import { patientRepository } from './patient.repository';
import { DoctorRepository } from '../doctor/doctor.repository';
import { UserRepository } from '../user/user.repository';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientDoctorEntity } from './entity/patient-doctor.entity';
import { PatientEntity } from './entity/patient.entity';
import { DoctorEntity } from '../doctor/entity/doctor.entity';
import { forwardRef } from '@nestjs/common';
import { PatientModule } from './patient.module';
import { UserModule } from 'src/user/user.module';
import { DoctorModule } from 'src/doctor/doctor.module';
import { UserEntity } from 'src/user/entity/user.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      PatientDoctorEntity,
      PatientEntity,
      DoctorEntity,
    ]),
    DoctorModule,
    UserModule,
    forwardRef(() => PatientModule),
    TypeOrmModule.forFeature([UserEntity]),
  ],
  controllers: [PatientDoctorController],
  providers: [
    PatientDoctorService,
    patientRepository,
    DoctorRepository,
    UserRepository,
  ],
})
export class PatientDoctorModule {}
