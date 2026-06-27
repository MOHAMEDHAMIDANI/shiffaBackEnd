import { PartialType, OmitType } from '@nestjs/swagger';
import { CreateStaffScheduleDto } from './create-staff-schedule.dto';

export class UpdateStaffScheduleDto extends PartialType(
  OmitType(CreateStaffScheduleDto, ['staffId'] as const),
) {}
