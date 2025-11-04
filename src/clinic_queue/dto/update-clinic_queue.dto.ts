import { PartialType } from '@nestjs/swagger';
import { CreateClinicQueueDto } from './create-clinic_queue.dto';

export class UpdateClinicQueueDto extends PartialType(CreateClinicQueueDto) {}


