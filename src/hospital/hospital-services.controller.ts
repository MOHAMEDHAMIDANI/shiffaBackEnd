import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseBoolPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { Scope } from 'src/common/scope/scope.decorator';
import { GetUserId } from 'src/common/decorators/user.decorator';
import { ALL_CLINIC_ROLES, role_type } from 'src/common/enum/all.enum';
import { HospitalServicesService } from './hospital-services.service';
import {
  AddServiceMemberDto,
  CreateHospitalServiceDto,
  UpdateHospitalServiceDto,
  UpdateServiceMemberDto,
} from './dto/hospital-service.dto';

/**
 * Hospital services (Cardiologie, Pédiatrie…) and the people working in them.
 * Writes need manage level (owner / director = CLINIC_ADMIN).
 */
@Controller('hospital/services')
@UseGuards(RolesGuard)
@Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
export class HospitalServicesController {
  constructor(private readonly services: HospitalServicesService) {}

  /** Services the signed-in doctor / staff member belongs to. */
  @Get('mine')
  mine(@GetUserId() userId: string, @Query('clinicId') clinicId?: string) {
    return this.services.myServices(userId, clinicId || undefined);
  }

  @Scope({ kind: 'clinic' })
  @Get('clinic/:clinicId')
  list(
    @Param('clinicId') clinicId: string,
    @Query('includeArchived', new ParseBoolPipe({ optional: true })) includeArchived?: boolean,
  ) {
    return this.services.listServices(clinicId, !!includeArchived);
  }

  @Scope(
    { kind: 'clinic', in: 'body', key: 'clinicId', level: 'manage' },
    { kind: 'clinic', in: 'body', key: 'branchId', optional: true, level: 'manage' },
  )
  @Post()
  create(@Body() dto: CreateHospitalServiceDto) {
    return this.services.createService(dto);
  }

  @Scope({ kind: 'department', level: 'manage' })
  @Put(':id')
  update(@Param('id') id: string, @Body() dto: UpdateHospitalServiceDto) {
    return this.services.updateService(id, dto);
  }

  @Scope({ kind: 'department' })
  @Get(':id/members')
  members(@Param('id') id: string) {
    return this.services.listMembers(id);
  }

  @Scope({ kind: 'department', level: 'manage' })
  @Post(':id/members')
  addMember(@Param('id') id: string, @Body() dto: AddServiceMemberDto) {
    return this.services.addMember(id, dto);
  }

  @Scope({ kind: 'service_member', key: 'memberId', level: 'manage' })
  @Put('members/:memberId')
  updateMember(@Param('memberId') memberId: string, @Body() dto: UpdateServiceMemberDto) {
    return this.services.updateMember(memberId, dto);
  }

  @Scope({ kind: 'service_member', key: 'memberId', level: 'manage' })
  @Delete('members/:memberId')
  removeMember(@Param('memberId') memberId: string) {
    return this.services.removeMember(memberId);
  }
}
