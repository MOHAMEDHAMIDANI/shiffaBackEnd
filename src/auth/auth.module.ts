import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { UserRepository } from 'src/user/user.repository';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserEntity } from 'src/user/entity/user.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { OtpService } from 'src/otp/otp.service';
import { UserModule } from 'src/user/user.module';
import { OtpModule } from 'src/otp/otp.module';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { patientRepository } from 'src/patient/patient.repository';

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity, DoctorEntity, ClinicEntity , PatientEntity]), JwtModule.registerAsync({
    imports: [ConfigModule],
    useFactory: async (ConfigService: ConfigService) => ({
      secret: ConfigService.get<string>('ACCESS_TOKEN_SECRET'),
      signOptions: { expiresIn: '1H' }
    }),
    inject: [ConfigService]
  }), UserModule, OtpModule],
  controllers: [AuthController],
  providers: [AuthService , patientRepository],
  exports: []
})
export class AuthModule { }
