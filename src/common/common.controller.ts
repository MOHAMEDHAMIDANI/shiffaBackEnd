import { Controller, Get } from '@nestjs/common';
import {
  leave_type,
  gender_type,
  employment_type,
  staff_role_type,
} from '../common/enum/all.enum';
import { SPECIALTY_KEYS } from '../specialty/catalog/specialties.data';
import { Public } from '../common/decorators/public.decorator';

@Controller('common')
export class CommonController {
  @Public()
  @Get('specialties')
  getSpecialties() {
    return SPECIALTY_KEYS;
  }

  @Public()
  @Get('leave-types')
  getLeaveTypes() {
    return Object.values(leave_type);
  }

  @Public()
  @Get('genders')
  getGenders() {
    return Object.values(gender_type);
  }

  @Public()
  @Get('employment-types')
  getEmploymentTypes() {
    return Object.values(employment_type);
  }

  @Public()
  @Get('staff-roles')
  getStaffRoles() {
    return Object.values(staff_role_type);
  }
}
