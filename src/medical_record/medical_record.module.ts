import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MedicalRecordController } from './medical_record.controller';
import { MedicalRecordService } from './medical_record.service';
import { MedicalRecordRepository } from './medical_record.repository';
import { MedicalRecordEntity } from './entity/medical_record.entity';

import { PatientModule } from 'src/patient/patient.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([MedicalRecordEntity]),
    JwtModule.register({}),
    PatientModule,
  ],
  controllers: [MedicalRecordController],
  providers: [MedicalRecordService, MedicalRecordRepository],
  exports: [MedicalRecordService, MedicalRecordRepository],
})
export class MedicalRecordModule {}
