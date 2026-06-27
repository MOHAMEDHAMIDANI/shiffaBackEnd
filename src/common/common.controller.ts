import { Controller, Get } from '@nestjs/common';
import {
  medical_specialty,
  leave_type,
  gender_type,
  employment_type,
  staff_role_type,
} from '../common/enum/all.enum';
import { Public } from '../common/decorators/public.decorator';

@Controller('common')
export class CommonController {
  @Public()
  @Get('specialties')
  getSpecialties() {
    return Object.values(medical_specialty);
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
