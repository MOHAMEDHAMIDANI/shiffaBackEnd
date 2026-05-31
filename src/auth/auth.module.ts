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
import { PatientClinicEntity } from 'src/patient/entity/patient-clinic.entity';
import { patientRepository } from 'src/patient/patient.repository';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { ClinicOwnerModule } from 'src/clinic_owner/clinic_owner.module';
import { SecurityAuditModule } from 'src/common/services/security-audit.module';
import { ClinicStaffEntity } from 'src/clinic_staff/entity/clinic_staff.entity';
import { PatientModule } from 'src/patient/patient.module';
import { SubscriptionModule } from 'src/subscription/subscription.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UserEntity,
      DoctorEntity,
      ClinicEntity,
      PatientEntity,
      ClinicOwnerEntity,
      ClinicStaffEntity,
      PatientClinicEntity,
    ]),
    JwtModule.registerAsync({
      global: true,
      imports: [ConfigModule],
      useFactory: async (configService: ConfigService) => ({
        secret: configService.get<string>('ACCESS_TOKEN_SECRET'),
        signOptions: { expiresIn: '15m' },
      }),
      inject: [ConfigService],
    }),
    UserModule,
    OtpModule,
    ClinicOwnerModule,
    SecurityAuditModule,
    PatientModule,
    SubscriptionModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, patientRepository],
  exports: [JwtModule],
})
export class AuthModule {}
