import { Module } from '@nestjs/common';
import { DoctorLeaveController } from './doctor_leave.controller';
import { DoctorLeaveService } from './doctor_leave.service';

@Module({
  controllers: [DoctorLeaveController],
  providers: [DoctorLeaveService]
})
export class DoctorLeaveModule {}
