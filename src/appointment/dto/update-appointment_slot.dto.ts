import { PartialType } from '@nestjs/swagger';
import { CreateAppointmentSlotDto } from './create-appointment_slot.dto';

export class UpdateAppointmentSlotDto extends PartialType(
  CreateAppointmentSlotDto,
) {}
