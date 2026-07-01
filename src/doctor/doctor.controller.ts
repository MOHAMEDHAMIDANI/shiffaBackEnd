import {
  Body,
  Controller,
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
import { DoctorService } from './doctor.service';
import { CreateDoctorDto } from './dto/create-doctor.dto';
import { UpdateDoctorDto } from './dto/update-doctor.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type, ALL_CLINIC_ROLES } from 'src/common/enum/all.enum';
import { Request } from 'express';
import { PublicDoctorProfileDto } from './dto/public-doctor.dto';
import { Public } from 'src/common/decorators/public.decorator';
import { ClaimInvitationDto } from './dto/claim-invitation.dto';
import { RatingRepository } from 'src/rating/rating.repository';

@Controller('doctor')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
export class DoctorController {
  constructor(
    private readonly service: DoctorService,
    private readonly ratingRepository: RatingRepository,
  ) {}

  @Post()
  create(@Req() req: Request, @Body() CreateDoctorDto: CreateDoctorDto) {
    const userId = req.user?.sub;
    return this.service.create(CreateDoctorDto, userId);
  }

  @Get()
  @Roles(...ALL_CLINIC_ROLES, role_type.DOCTOR)
  findAll(
    @Query('clinicId') clinicId?: string,
    @Query('branchId') branchId?: string,
  ) {
    if (branchId) {
      return this.service.findByBranch(branchId);
    }
    if (clinicId) {
      return this.service.findByClinic(clinicId);
    }
    return this.service.findAll();
  }

  @Get('my-clinics')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR)
  async findMyBranches(@Req() req: Request) {
    const userId = req.user?.sub;
    return this.service.findOne(userId);
  }

  @Public()
  @Post('claim-invitation')
  claimInvitation(@Body() dto: ClaimInvitationDto) {
    return this.service.claimInvitation(dto);
  }

  @Public()
  @Get('invitation/:token')
  getInvitationDetails(@Param('token') token: string) {
    return this.service.getInvitationDetails(token);
  }

  @Patch(':id/activate')
  activate(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
  ) {
    const ownerId = req.user?.sub;
    return this.service.activateDoctor(id, ownerId);
  }

  @Post(':id/resend-invitation')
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
  update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Req() req: Request,
    @Body() dto: UpdateDoctorDto,
  ) {
    const ownerId = req.user?.sub;
    return this.service.update(id, dto, ownerId);
  }

  @Patch('raw/:id')
  updateRaw(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() payload: Record<string, any>,
  ) {
    return this.service.updateRaw(id, payload);
  }

  @Delete(':id')
  remove(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return this.service.remove(id);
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
