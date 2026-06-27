import { PartialType } from '@nestjs/swagger';
import { CreateDoctorLeaveRequestDto } from './create-doctor_leave.dto';

export class UpdateDoctorLeaveRequestDto extends PartialType(
  CreateDoctorLeaveRequestDto,
) {}
