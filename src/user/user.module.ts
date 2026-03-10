import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { UserController } from './user.controller';
import { UserService } from './user.service';
import { UserEntity } from './entity/user.entity';
import { UserRepository } from './user.repository';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { PatientModule } from 'src/patient/patient.module';
import { OtpModule } from 'src/otp/otp.module';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { SupabaseService } from 'src/supabase/supabase.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([UserEntity, PatientEntity, DoctorEntity, ClinicOwnerEntity]),
    JwtModule.register({}),
    ConfigModule,
    forwardRef(() => PatientModule),
    forwardRef(() => OtpModule),
  ],
  controllers: [UserController],
  providers: [UserService, UserRepository , SupabaseService],
  exports: [UserService, UserRepository]
})
export class UserModule { }
