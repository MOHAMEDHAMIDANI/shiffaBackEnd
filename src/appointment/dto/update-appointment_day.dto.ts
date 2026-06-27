import { PartialType } from '@nestjs/swagger';
import { CreateAppointmentDayDto } from './create-appointment_day.dto';

export class UpdateAppointmentDayDto extends PartialType(
  CreateAppointmentDayDto,
) {}
