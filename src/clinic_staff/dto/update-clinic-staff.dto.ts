import { PartialType } from '@nestjs/swagger';
import { CreateClinicStaffDto } from './create-clinic-staff.dto';
import { staff_status } from 'src/common/enum/all.enum';
import { IsEnum, IsOptional } from 'class-validator';

export class UpdateClinicStaffDto extends PartialType(CreateClinicStaffDto) {
  @IsOptional()
  @IsEnum(staff_status)
  status?: staff_status;
}
