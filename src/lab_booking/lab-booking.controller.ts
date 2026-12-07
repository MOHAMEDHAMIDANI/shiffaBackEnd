import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { FacilityScoped } from 'src/common/decorators/facility-scoped.decorator';
import { AuthGuard } from 'src/auth/auth.guard';
import { Public } from 'src/common/decorators/public.decorator';
import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { localDay } from 'src/radiology_booking/radiology-booking.service';
import { LabBookingService } from './lab-booking.service';
import { BookTestsDto, ReplaceLabHoursDto } from './lab-booking.dto';

const uuid = new ParseUUIDPipe();

// ═════════════════════════════════════════════════════════════════════════════
// Lab staff: sampling hours, desk booking, check-in, lab queue.
// Every route checks the caller against THIS lab.
// ═════════════════════════════════════════════════════════════════════════════
@Controller('lab-desk/:clinicId')
@UseGuards(AuthGuard)
@FacilityScoped() // member() / can() against :clinicId in every handler
export class LabDeskController {
  constructor(
    private readonly svc: LabBookingService,
    private readonly access: PatientAccessService,
  ) {}

  private async member(req: any, clinicId: string) {
    if (!(await this.access.canAccessClinic(req.user, clinicId))) throw new ForbiddenException('No access to this lab');
  }
  private async can(req: any, clinicId: string, ...permissions: string[]) {
    for (const p of permissions) if (await this.access.hasFacilityPermission(req.user, clinicId, p)) return;
    throw new ForbiddenException(`Permission required: ${permissions[0]}`);
  }

  @Get('hours')
  async hours(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.getHours(clinicId);
  }
  @Put('hours')
  async replaceHours(@Param('clinicId', uuid) clinicId: string, @Body() dto: ReplaceLabHoursDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.svc.replaceHours(clinicId, dto);
  }

  @Get('catalog')
  async catalog(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.catalog(clinicId);
  }
  @Get('slots')
  async slots(@Param('clinicId', uuid) clinicId: string, @Query('date') date: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.getSlots(clinicId, date);
  }
  @Get('slots/empty-reason')
  async emptyReason(@Param('clinicId', uuid) clinicId: string, @Query('date') date: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.slotsEmptyReason(clinicId, date);
  }
  @Get('day')
  async day(@Param('clinicId', uuid) clinicId: string, @Query('date') date: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.dayList(clinicId, date || localDay());
  }
  @Post('bookings')
  async deskBook(@Param('clinicId', uuid) clinicId: string, @Body() dto: BookTestsDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_LAB_ORDERS');
    if (!dto.patientId) throw new BadRequestException('patientId is required');
    if (!(await this.access.canReadPatient(req.user, dto.patientId))) throw new ForbiddenException('Unknown patient for this lab');
    const order = await this.svc.book(clinicId, dto, { userId: req.user.sub, patientId: dto.patientId, online: false });
    return { orderId: order.id, accessionNumber: order.accessionNumber, scheduledFor: order.scheduledFor };
  }
  @Post('orders/:orderId/check-in')
  async checkIn(@Param('clinicId', uuid) clinicId: string, @Param('orderId', uuid) orderId: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_LAB_ORDERS', 'MANAGE_QUEUE');
    return this.svc.checkIn(clinicId, orderId, req.user.sub);
  }

  // Lab queue (one per day)
  @Get('queue')
  async board(@Param('clinicId', uuid) clinicId: string, @Query('date') date: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.board(clinicId, date || undefined);
  }
  @Get('queue/history')
  async history(@Param('clinicId', uuid) clinicId: string, @Query('days') days: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.queueHistory(clinicId, Number(days) || 30);
  }
  @Post('queue/call-next')
  async callNext(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_QUEUE', 'MANAGE_LAB_ORDERS');
    return this.svc.callNext(clinicId, req.user.sub);
  }
  @Post('queue/state/:action')
  async queueState(@Param('clinicId', uuid) clinicId: string, @Param('action') action: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_QUEUE', 'MANAGE_LAB_ORDERS');
    if (!['open', 'pause', 'resume', 'close'].includes(action)) throw new BadRequestException('Unknown action');
    return this.svc.setQueueState(clinicId, action as any);
  }
  @Post('tickets/:ticketId/:action')
  async ticket(
    @Param('clinicId', uuid) clinicId: string,
    @Param('ticketId', uuid) ticketId: string,
    @Param('action') action: string,
    @Req() req: any,
  ) {
    await this.can(req, clinicId, 'MANAGE_QUEUE', 'MANAGE_LAB_ORDERS');
    if (!['start', 'complete', 'no-show'].includes(action)) throw new BadRequestException('Unknown action');
    return this.svc.ticketAction(clinicId, ticketId, action as any, req.user.sub);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// Patients: a lab's tests + free times, book, follow and cancel.
// ═════════════════════════════════════════════════════════════════════════════
@Controller('lab-booking')
@UseGuards(AuthGuard)
export class LabBookingController {
  constructor(private readonly svc: LabBookingService) {}

  @Public()
  @Get('labs/:clinicId')
  info(@Param('clinicId', uuid) clinicId: string) {
    return this.svc.publicInfo(clinicId);
  }

  @Public()
  @Get('labs/:clinicId/slots')
  slots(@Param('clinicId', uuid) clinicId: string, @Query('date') date: string) {
    return this.svc.getSlots(clinicId, date);
  }

  @Public()
  @Get('labs/:clinicId/slots/empty-reason')
  emptyReason(@Param('clinicId', uuid) clinicId: string, @Query('date') date: string) {
    return this.svc.slotsEmptyReason(clinicId, date);
  }

  /** Book for oneself or a family member (the patient record is linked to the lab). */
  @Post('labs/:clinicId/book')
  @ActingPatientAware('BOOK')
  async book(
    @Param('clinicId', uuid) clinicId: string,
    @Body() dto: BookTestsDto,
    @Req() req: any,
    @ActingPatientId() actingPatientId?: string,
  ) {
    const patientId = await this.svc.patientIdForUser(req.user.sub, clinicId, actingPatientId);
    const order = await this.svc.book(clinicId, { ...dto, patientId: undefined }, { userId: req.user.sub, patientId, online: true });
    return { orderId: order.id, accessionNumber: order.accessionNumber, scheduledFor: order.scheduledFor };
  }

  @Get('my')
  @ActingPatientAware('VIEW')
  my(@Req() req: any, @ActingPatientId() actingPatientId?: string) {
    return actingPatientId ? this.svc.myBookings(actingPatientId, true) : this.svc.myBookings(req.user.sub);
  }

  @Post('my/:orderId/cancel')
  @ActingPatientAware('BOOK')
  cancel(@Param('orderId', uuid) orderId: string, @Req() req: any, @ActingPatientId() actingPatientId?: string) {
    return this.svc.cancelMine(req.user.sub, orderId, actingPatientId);
  }
}
