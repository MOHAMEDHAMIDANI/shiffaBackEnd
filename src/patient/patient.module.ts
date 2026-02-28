import { Module, forwardRef } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { PatientController } from './patient.controller';
import { PatientService } from './patient.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientEntity } from './entity/patient.entity';
import { patientRepository } from './patient.repository';
import { UserModule } from 'src/user/user.module';

@Module({
  imports: [TypeOrmModule.forFeature([PatientEntity]), JwtModule.register({}), ConfigModule, forwardRef(() => UserModule)],
  controllers: [PatientController],
  providers: [PatientService, patientRepository],
  exports: [PatientService, patientRepository, TypeOrmModule],
})
export class PatientModule {}
