import { Body, Controller, Delete, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req, SetMetadata, UseGuards } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { ParticipantType } from 'src/common/enum/all.enum';
import { PharmacyChatService } from '../chat/pharmacy-chat.service';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { PatientRxService } from './patient-rx.service';
import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
import { AddressDto, CreateRxRequestDto, RxMatchDto, UpdateAddressDto } from './dto/rx-journey.dto';

const userId = (req: any): string => req.user.sub || req.user.id;

class PatientChatDto {
  @IsOptional() @IsString() @MaxLength(2000) message?: string;
}

/** Patient side of the prescription journey (plan step 08 §6). */
@ApiTags('Patient · Pharmacy')
@ApiBearerAuth()
// Not under /patient: GET /patient/:id (PatientController) would catch these paths
@Controller('my-pharmacy')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.USER, role_type.PATIENT)
@SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
export class PatientRxController {
  constructor(
    private readonly service: PatientRxService,
    private readonly chat: PharmacyChatService,
    private readonly dataSource: DataSource,
  ) {}

  /** Patient → pharmacy of one of their orders (opens / reuses the pharmacy ↔ patient thread). */
  @Post('requests/:id/chat')
  async chatWithPharmacy(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PatientChatDto) {
    const [r] = await this.dataSource.query(`SELECT clinic_id, number FROM pharmacy_rx_request WHERE id = $1 AND user_id = $2`, [id, userId(req)]);
    if (!r) throw new NotFoundException('Request not found');
    return this.chat.openPatientThread({
      clinicId: r.clinic_id,
      patientUserId: userId(req),
      actorUserId: userId(req),
      actorType: ParticipantType.PATIENT,
      requestNumber: r.number,
      message: dto.message,
    });
  }

  /** Valid prescriptions whose medicines have no reminder yet (bought outside Shiffa). */
  @Get('reminders/pending')
  @ActingPatientAware('VIEW')
  pendingReminders(@Req() req: any, @ActingPatientId() actingPatientId?: string) {
    return this.service.pendingReminderPrescriptions(userId(req), actingPatientId);
  }

  @Post('prescriptions/:id/reminders')
  @ActingPatientAware('MANAGE')
  startReminders(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @ActingPatientId() actingPatientId?: string) {
    return this.service.startReminders(userId(req), id, actingPatientId);
  }

  @Get('rx-journey/prompts')
  prompts(@Req() req: any) {
    return this.service.prompts(userId(req));
  }

  @Post('rx-journey/prompts/:id/dismiss')
  dismiss(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.dismissPrompt(userId(req), id);
  }

  @Post('rx-journey/match')
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  match(@Req() req: any, @Body() dto: RxMatchDto) {
    return this.service.match(userId(req), dto);
  }

  @Post('rx-requests')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  create(@Req() req: any, @Body() dto: CreateRxRequestDto) {
    return this.service.createRequests(userId(req), dto);
  }

  @Get('rx-requests')
  list(@Req() req: any) {
    return this.service.listRequests(userId(req));
  }

  @Get('rx-requests/:id')
  get(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.getRequest(userId(req), id);
  }

  @Post('rx-requests/:id/cancel')
  cancel(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.cancel(userId(req), id);
  }

  @Get('favorite-pharmacies')
  favourites(@Req() req: any) {
    return this.service.favourites(userId(req));
  }

  @Post('favorite-pharmacies/:clinicId')
  addFavourite(@Req() req: any, @Param('clinicId', ParseUUIDPipe) clinicId: string) {
    return this.service.addFavourite(userId(req), clinicId);
  }

  @Delete('favorite-pharmacies/:clinicId')
  removeFavourite(@Req() req: any, @Param('clinicId', ParseUUIDPipe) clinicId: string) {
    return this.service.removeFavourite(userId(req), clinicId);
  }

  @Get('addresses')
  addresses(@Req() req: any) {
    return this.service.addresses(userId(req));
  }

  @Post('addresses')
  addAddress(@Req() req: any, @Body() dto: AddressDto) {
    return this.service.addAddress(userId(req), dto);
  }

  @Patch('addresses/:id')
  updateAddress(@Req() req: any, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAddressDto) {
    return this.service.updateAddress(userId(req), id, dto);
  }

  @Delete('addresses/:id')
  removeAddress(@Req() req: any, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.removeAddress(userId(req), id);
  }
}
