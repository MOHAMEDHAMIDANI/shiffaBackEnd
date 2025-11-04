import { PartialType } from '@nestjs/swagger';
import { CreateClinicOwnerDto } from './create-clinic_owner.dto';

export class UpdateClinicOwnerDto extends PartialType(CreateClinicOwnerDto) {}


