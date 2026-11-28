import {
  Body,
  Controller,
  ForbiddenException,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { DoctorService } from './doctor.service';
import { CreateDoctorDto } from './dto/create-doctor.dto';
import { UpdateDoctorDto } from './dto/update-doctor.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import {
  role_type,
  ALL_CLINIC_ROLES,
  staff_permission,
} from 'src/common/enum/all.enum';
import { Request } from 'express';
import { PermissionsGuard } from 'src/common/guards/permissions.guard';
import { Permissions } from 'src/common/decorators/permissions.decorator';
import { PublicDoctorProfileDto } from './dto/public-doctor.dto';
import { Public } from 'src/common/decorators/public.decorator';
import { ClaimInvitationDto } from './dto/claim-invitation.dto';
import { RatingRepository } from 'src/rating/rating.repository';
import { RegisterSelfAsDoctorDto } from './dto/register-self.dto';
import { PatientAccessService } from 'src/patient/patient-access.service';

@Controller('doctor')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
export class DoctorController {
  constructor(
    private readonly service: DoctorService,
    private readonly ratingRepository: RatingRepository,
    private readonly patientAccessService: PatientAccessService,
  ) {}

  @Post()
  @UseGuards(PermissionsGuard)
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  create(@Req() req: Request, @Body() CreateDoctorDto: CreateDoctorDto) {
    const userId = req.user?.sub;
    return this.service.create(CreateDoctorDto, userId);
  }

  @Post('register-self')
  @Roles(role_type.CLINIC_OWNER, role_type.HOSPITAL_OWNER, role_type.RADIOLOGY_OWNER, role_type.LAB_OWNER) // owners adding themselves (also as radiologist / biologist)
  registerSelf(@Req() req: Request, @Body() dto: RegisterSelfAsDoctorDto) {
    const userId = req.user?.sub;
    return this.service.registerSelf(userId, dto);
  }

  @Get()
  @Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
  async findAll(
    @Req() req: Request,
    @Query('clinicId') clinicId?: string,
    @Query('branchId') branchId?: string,
  ) {
    const user: any = req.user;
    if (branchId || clinicId) {
      // Only members of that facility may list its doctors.
      if (!(await this.patientAccessService.canAccessClinic(user, (branchId || clinicId)!))) {
        throw new ForbiddenException('No access to this facility');
      }
      return branchId
        ? this.service.findByBranch(branchId)
        : this.service.findByClinic(clinicId!);
    }
    if (this.patientAccessService.isPlatformAdmin(user)) {
      return this.service.findAll();
    }
    return this.service.findForCaller(user?.sub);
  }

  @Get('my-clinics')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR)
  async findMyBranches(@Req() req: Request) {
    const userId = req.user?.sub;
    const doctor: any = await this.service.findOne(userId);
    // The clinic doctor portal only offers clinics / hospitals: his radiology center or lab
    // links are used from their own portals.
    if (doctor?.associations) {
      doctor.associations = doctor.associations.filter(
        (a: any) => !['RADIOLOGY', 'LABORATORY', 'PHARMACY'].includes(a.branch?.clinic?.facilityType),
      );
    }
    return doctor;
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('claim-invitation')
  claimInvitation(@Body() dto: ClaimInvitationDto) {
    return this.service.claimInvitation(dto);
  }

  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('invitation/:token')
  getInvitationDetails(@Param('token') token: string) {
    return this.service.getInvitationDetails(token);
  }

  @Patch(':id/activate')
  @UseGuards(PermissionsGuard)
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  activate(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ) {
    const ownerId = req.user?.sub;
    return this.service.activateDoctor(id, ownerId);
  }

  @Post(':id/resend-invitation')
  @UseGuards(PermissionsGuard)
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  resendInvitation(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ) {
    const ownerId = req.user?.sub;
    return this.service.resendInvitation(id, ownerId);
  }

  @Get(':id')
  @Roles(...ALL_CLINIC_ROLES)
  findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.findOne(id);
  }

  @Patch(':id')
  @UseGuards(PermissionsGuard)
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
    @Body() dto: UpdateDoctorDto,
  ) {
    const ownerId = req.user?.sub;
    return this.service.update(id, dto, ownerId);
  }

  @Patch('raw/:id')
  @UseGuards(PermissionsGuard)
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  updateRaw(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() payload: Record<string, any>,
    @Req() req: Request,
  ) {
    return this.service.updateRaw(id, payload, req.user?.sub);
  }

  @Delete(':id')
  @UseGuards(PermissionsGuard)
  @Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, ...ALL_CLINIC_ROLES)
  @Permissions(staff_permission.MANAGE_STAFF)
  remove(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ) {
    return this.service.remove(id, req.user?.sub);
  }

  @Put(':id/rate')
  @Roles(role_type.PATIENT)
  async rateDoctor(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body('rating') rating: number,
    @Req() req: Request,
  ) {
    const userId = req.user?.sub;
    return this.service.rateDoctor(id, userId, rating);
  }
}

/** Public doctor profile — no auth, separate controller to avoid route conflicts. */
@Public()
@Controller('public')
export class PublicDoctorController {
  constructor(private readonly service: DoctorService) {}

  @Get('doctor/:id')
  getPublicDoctor(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
  ): Promise<PublicDoctorProfileDto> {
    return this.service.getPublicDoctorProfile(id);
  }
}
