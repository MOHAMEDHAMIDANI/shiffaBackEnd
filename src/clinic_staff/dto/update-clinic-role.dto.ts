import { PartialType } from '@nestjs/swagger';
import { CreateClinicRoleDto } from './create-clinic-role.dto';

export class UpdateClinicRoleDto extends PartialType(CreateClinicRoleDto) {}
