import { Module } from '@nestjs/common';
import { DoctorClinicController } from './doctor_clinic.controller';
import { DoctorClinicService } from './doctor_clinic.service';

@Module({
  controllers: [DoctorClinicController],
  providers: [DoctorClinicService],
})
export class DoctorClinicModule {}
