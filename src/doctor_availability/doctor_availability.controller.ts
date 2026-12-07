import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Req,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { DoctorAvailabilityService } from './doctor_availability.service';
import { QueryDoctorAvailabilityDto } from './dto/query-doctor_availability.dto';
import { CreateDoctorAvailabilityDto } from './dto/create-doctor_availability.dto';
import { UpdateDoctorAvailabilityDto } from './dto/update-doctor_availability.dto';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@Controller('doctor-availability')
@UseGuards(AuthGuard)
@AuthorizedInHandler('writes: assertCanEdit (doctor or facility manager), reads: public opening hours used for booking')
export class DoctorAvailabilityController {
  constructor(
    private readonly doctorAvailabilityService: DoctorAvailabilityService,
    private readonly access: PatientAccessService,
  ) {}

  /**
   * Who may change a doctor's working hours: the doctor, or someone who
   * manages schedules at the facility of those hours.
   */
  private async assertCanEdit(user: any, doctorId: string, facilityId?: string | null) {
    if (this.access.isPlatformAdmin(user)) return;
    const links = await this.access.getDoctorLinks(doctorId);
    if (links.userId && links.userId === user?.sub) return;
    const facilities = facilityId ? [facilityId] : links.clinicIds;
    for (const id of facilities) {
      if (await this.access.hasFacilityPermission(user, id, 'MANAGE_SCHEDULES')) return;
    }
    throw new ForbiddenException('You cannot change the working hours of this doctor');
  }

  @Post()
  async create(@Body() dto: CreateDoctorAvailabilityDto, @Req() req: any) {
    await this.assertCanEdit(req.user, dto.doctorId, dto.clinicId || dto.branchId || null);
    return this.doctorAvailabilityService.create(dto);
  }

  @Get()
  findAll(
    @Query('doctorId') doctorId?: string,
    @Query('clinicId') clinicId?: string,
    @Query('branchId') branchId?: string,
  ) {
    if (branchId) {
      return this.doctorAvailabilityService.findByBranchId(branchId);
    }
    if (doctorId) {
      return this.doctorAvailabilityService.findByDoctorId(doctorId);
    }
    if (clinicId) {
      return this.doctorAvailabilityService.findByClinicId(clinicId);
    }
    // no unfiltered dump of every facility's schedules
    return [];
  }

  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.doctorAvailabilityService.findOne(id);
  }

  @Patch(':id')
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateDoctorAvailabilityDto,
    @Req() req: any,
  ) {
    const row: any = await this.doctorAvailabilityService.findOne(id);
    await this.assertCanEdit(req.user, row.doctorId, row.clinicId || row.branchId || null);
    // Moving the hours to another facility needs rights there too.
    const target = dto.clinicId || dto.branchId;
    if (target && target !== row.clinicId && target !== row.branchId) await this.assertCanEdit(req.user, row.doctorId, target);
    return this.doctorAvailabilityService.update(id, { ...dto, doctorId: row.doctorId } as any);
  }

  @Delete(':id')
  async remove(@Param('id', new ParseUUIDPipe()) id: string, @Req() req: any) {
    const row: any = await this.doctorAvailabilityService.findOne(id);
    await this.assertCanEdit(req.user, row.doctorId, row.clinicId || row.branchId || null);
    return this.doctorAvailabilityService.remove(id);
  }

  @Post(':doctorId/query')
  queryAvailability(
    @Param('doctorId', new ParseUUIDPipe()) doctorId: string,
    @Body() dto: QueryDoctorAvailabilityDto,
  ) {
    return this.doctorAvailabilityService.getAvailability(doctorId, dto);
  }
}
