import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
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
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { FacilityScoped } from 'src/common/decorators/facility-scoped.decorator';
import { AuthGuard } from 'src/auth/auth.guard';
import { radiology_modality } from 'src/common/enum/all.enum';
import { Public } from 'src/common/decorators/public.decorator';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { RadiologyBookingService, localDay } from './radiology-booking.service';
import { BookExamDto, CheckInDto, CollectDto, ConventionDto, ReplaceScheduleDto, UpsertExamDto, FacilityInvoiceDto } from './dto/radiology-booking.dto';
import { RadiologyBillingService } from './radiology-billing.service';
import { RadiologyAnalyticsService } from './radiology-analytics.service';

const uuid = new ParseUUIDPipe();
const MODALITIES: string[] = Object.values(radiology_modality);

// ═════════════════════════════════════════════════════════════════════════════
// Center staff: rooms, catalog, department hours, desk booking, check-in,
// room queues. Every route checks the caller against THIS center.
// ═════════════════════════════════════════════════════════════════════════════
@Controller('radiology/:clinicId')
@UseGuards(AuthGuard)
@FacilityScoped() // member() / can() / canQueue() against :clinicId in every handler
export class RadiologyDepartmentController {
  constructor(
    private readonly svc: RadiologyBookingService,
    private readonly access: PatientAccessService,
    private readonly billing: RadiologyBillingService,
    private readonly analytics: RadiologyAnalyticsService,
  ) {}

  private async member(req: any, clinicId: string) {
    if (!(await this.access.canAccessClinic(req.user, clinicId))) throw new ForbiddenException('No access to this center');
  }
  private async can(req: any, clinicId: string, permission: string) {
    if (!(await this.access.hasFacilityPermission(req.user, clinicId, permission))) {
      throw new ForbiddenException(`Permission required: ${permission}`);
    }
  }
  private async canQueue(req: any, clinicId: string) {
    const ok =
      (await this.access.canActOnImagingFacility(req.user, clinicId, 'perform')) ||
      (await this.access.hasFacilityPermission(req.user, clinicId, 'MANAGE_QUEUE'));
    if (!ok) throw new ForbiddenException('Permission required: MANAGE_QUEUE');
  }

  // Exam catalog
  @Get('exams')
  async exams(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.listExams(clinicId);
  }
  @Post('exams')
  async createExam(@Param('clinicId', uuid) clinicId: string, @Body() dto: UpsertExamDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.svc.createExam(clinicId, dto);
  }
  @Patch('exams/:examId')
  async updateExam(@Param('clinicId', uuid) clinicId: string, @Param('examId', uuid) examId: string, @Body() dto: UpsertExamDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.svc.updateExam(clinicId, examId, dto);
  }
  @Delete('exams/:examId')
  async deleteExam(@Param('clinicId', uuid) clinicId: string, @Param('examId', uuid) examId: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.svc.deactivateExam(clinicId, examId);
  }

  // Department hours / capacity
  @Get('schedule')
  async schedule(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.getSchedule(clinicId);
  }
  @Put('schedule')
  async replaceSchedule(@Param('clinicId', uuid) clinicId: string, @Body() dto: ReplaceScheduleDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.svc.replaceSchedule(clinicId, dto);
  }

  // Desk
  @RequireFeature('radiology_scheduling')
  @Get('slots')
  async slots(@Param('clinicId', uuid) clinicId: string, @Query('examId', uuid) examId: string, @Query('date') date: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.getSlots(clinicId, examId, date);
  }
  /** No free slot that day: why (closed, no hours for the modality, exam too long, full). */
  @RequireFeature('radiology_scheduling')
  @Get('slots/empty-reason')
  async slotsEmptyReason(@Param('clinicId', uuid) clinicId: string, @Query('examId', uuid) examId: string, @Query('date') date: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.slotsEmptyReason(clinicId, examId, date);
  }
  @Get('day')
  async day(@Param('clinicId', uuid) clinicId: string, @Query('date') date: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.dayList(clinicId, date || localDay());
  }
  @RequireFeature('radiology_scheduling')
  @Post('bookings')
  async deskBook(@Param('clinicId', uuid) clinicId: string, @Body() dto: BookExamDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_IMAGING_ORDERS');
    if (!dto.patientId) throw new BadRequestException('patientId is required');
    if (!(await this.access.canReadPatient(req.user, dto.patientId))) throw new ForbiddenException('Unknown patient for this center');
    return this.svc.book(clinicId, dto, { userId: req.user.sub, patientId: dto.patientId, online: false });
  }
  @RequireFeature('radiology_scheduling')
  @Post('orders/:orderId/check-in')
  async checkIn(@Param('clinicId', uuid) clinicId: string, @Param('orderId', uuid) orderId: string, @Body() dto: CheckInDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_IMAGING_ORDERS');
    // Taking money (or deferring it) is a cashier action.
    if ((await this.billing.getPolicy(clinicId)) === 'PAY_AT_CHECKIN' || dto?.payLater) {
      await this.can(req, clinicId, 'MANAGE_BILLING');
    }
    return this.svc.checkIn(clinicId, orderId, req.user.sub, (dto ?? {}) as any);
  }

  // Billing (cashier)
  @Get('billing/settings')
  async billingSettings(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.member(req, clinicId);
    return { policy: await this.billing.getPolicy(clinicId) };
  }
  @RequireFeature('billing')
  @Put('billing/settings')
  async setBillingSettings(@Param('clinicId', uuid) clinicId: string, @Body() body: { policy: any }, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_SETTINGS');
    return this.billing.setPolicy(clinicId, body?.policy);
  }
  @Get('billing/conventions')
  async conventions(@Param('clinicId', uuid) clinicId: string, @Query('all') all: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.billing.listConventions(clinicId, all === 'true');
  }
  @RequireFeature('billing')
  @Post('billing/conventions')
  async createConvention(@Param('clinicId', uuid) clinicId: string, @Body() dto: ConventionDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.saveConvention(clinicId, dto as any);
  }
  @RequireFeature('billing')
  @Patch('billing/conventions/:id')
  async updateConvention(@Param('clinicId', uuid) clinicId: string, @Param('id', uuid) id: string, @Body() dto: ConventionDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.saveConvention(clinicId, dto as any, id);
  }
  @RequireFeature('billing')
  @Get('billing/conventions/:id/statement')
  async statement(@Param('clinicId', uuid) clinicId: string, @Param('id', uuid) id: string, @Query('month') month: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.conventionStatement(clinicId, id, month);
  }
  @Get('orders/:orderId/quote')
  async quote(
    @Param('clinicId', uuid) clinicId: string,
    @Param('orderId', uuid) orderId: string,
    @Query('examId') examId: string,
    @Query('conventionId') conventionId: string,
    @Req() req: any,
  ) {
    await this.member(req, clinicId);
    if ((await this.svc.facilityOfOrder(orderId)) !== clinicId) throw new ForbiddenException('Exam of another center');
    return this.billing.quote(clinicId, orderId, examId || undefined, conventionId || null);
  }
  @Get('billing/day')
  async billingDay(@Param('clinicId', uuid) clinicId: string, @Query('date') date: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.day(clinicId, date || localDay());
  }
  @RequireFeature('analytics')
  @Get('analytics')
  async centerAnalytics(@Param('clinicId', uuid) clinicId: string, @Query('from') from: string, @Query('to') to: string, @Req() req: any) {
    await this.can(req, clinicId, 'VIEW_ANALYTICS');
    return this.analytics.overview(clinicId, from, to);
  }
  @RequireFeature('billing')
  @Get('billing/invoices')
  async billingInvoices(
    @Param('clinicId', uuid) clinicId: string,
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('status') status: string,
    @Req() req: any,
  ) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.invoices(clinicId, from, to, status);
  }
  /** Cashier invoice from the center's own exam catalog (no request needed). */
  @RequireFeature('billing')
  @Post('billing/invoices')
  async createInvoice(@Param('clinicId', uuid) clinicId: string, @Body() dto: FacilityInvoiceDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.facilityInvoice(clinicId, req.user.sub, 'RADIOLOGY', dto);
  }
  @RequireFeature('billing')
  @Get('billing/report')
  async billingReport(@Param('clinicId', uuid) clinicId: string, @Query('from') from: string, @Query('to') to: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.report(clinicId, from, to);
  }
  @RequireFeature('billing')
  @Get('billing/unpaid')
  async unpaid(@Param('clinicId', uuid) clinicId: string, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.unpaid(clinicId);
  }
  @RequireFeature('billing')
  @Post('billing/invoices/:invoiceId/collect')
  async collect(@Param('clinicId', uuid) clinicId: string, @Param('invoiceId', uuid) invoiceId: string, @Body() dto: CollectDto, @Req() req: any) {
    await this.can(req, clinicId, 'MANAGE_BILLING');
    return this.billing.collect(clinicId, invoiceId, req.user.sub, dto as any);
  }

  // Center queue (one per day, called by exam type)
  @RequireFeature('queue_management')
  @Get('queue')
  async board(@Param('clinicId', uuid) clinicId: string, @Query('date') date: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.board(clinicId, date || undefined);
  }
  @RequireFeature('queue_management')
  @Get('queue/history')
  async queueHistory(@Param('clinicId', uuid) clinicId: string, @Query('days') days: string, @Req() req: any) {
    await this.member(req, clinicId);
    return this.svc.queueHistory(clinicId, Number(days) || 30);
  }
  @RequireFeature('queue_management')
  @Post('queue/call-next')
  async callNext(@Param('clinicId', uuid) clinicId: string, @Body() body: { modality: string }, @Req() req: any) {
    await this.canQueue(req, clinicId);
    if (!MODALITIES.includes(body?.modality)) throw new BadRequestException('modality is required');
    return this.svc.callNext(clinicId, body.modality, req.user.sub);
  }
  @RequireFeature('queue_management')
  @Post('queue/state/:action')
  async queueState(@Param('clinicId', uuid) clinicId: string, @Param('action') action: string, @Req() req: any) {
    await this.canQueue(req, clinicId);
    if (!['open', 'pause', 'resume', 'close'].includes(action)) throw new BadRequestException('Unknown action');
    return this.svc.setQueueState(clinicId, action as any);
  }
  @RequireFeature('queue_management')
  @Post('tickets/:ticketId/:action')
  async ticket(
    @Param('clinicId', uuid) clinicId: string,
    @Param('ticketId', uuid) ticketId: string,
    @Param('action') action: string,
    @Body() body: { modality?: string },
    @Req() req: any,
  ) {
    await this.canQueue(req, clinicId);
    if (!['start', 'complete', 'no-show'].includes(action)) throw new BadRequestException('Unknown action');
    return this.svc.ticketAction(clinicId, ticketId, action as any, req.user.sub, body?.modality);
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// Patients: browse a center's exams, see free times, book, follow and cancel.
// ═════════════════════════════════════════════════════════════════════════════
@Controller('radiology-booking')
@UseGuards(AuthGuard)
export class RadiologyBookingController {
  constructor(
    private readonly svc: RadiologyBookingService,
    private readonly billing: RadiologyBillingService,
  ) {}

  @Public()
  @Get('centers')
  centers(@Query('q') q?: string) {
    return this.svc.searchCenters(q);
  }

  @Public()
  @Get('centers/:clinicId')
  async center(@Param('clinicId', uuid) clinicId: string) {
    const center = await this.svc.getCenter(clinicId);
    if (center.facilityType !== 'RADIOLOGY') throw new BadRequestException('Not a radiology center');
    const [exams, schedule, conventions] = await Promise.all([
      this.svc.listExams(clinicId, true),
      this.svc.getSchedule(clinicId),
      this.billing.listConventions(clinicId, false),
    ]);
    // Opening hours per day (union of the exam types' hours), for the public page.
    const byDay = new Map<number, { open: string; close: string }>();
    for (const r of schedule as any[]) {
      const cur = byDay.get(r.dayOfWeek);
      byDay.set(r.dayOfWeek, {
        open: !cur || r.openTime < cur.open ? r.openTime : cur.open,
        close: !cur || r.closeTime > cur.close ? r.closeTime : cur.close,
      });
    }
    return {
      id: center.id,
      name: center.name,
      // a hospital's radiology takes tickets, not appointments
      onlineBooking: !center.inHospital && exams.length > 0 && schedule.length > 0,
      hours: [...byDay.entries()].sort((a, b) => a[0] - b[0]).map(([dayOfWeek, h]) => ({ dayOfWeek, ...h })),
      modalities: [...new Set((schedule as any[]).map((r) => r.modality))],
      conventions: (conventions as any[]).map((c) => ({ name: c.name, type: c.type })),
      exams: exams.map((e) => ({
        id: e.id, name: e.name, modality: e.modality, bodyRegion: e.bodyRegion, contrast: e.contrast,
        durationMin: e.durationMin, preparationText: e.preparationText, price: e.price,
      })),
    };
  }

  @Public()
  @Get('centers/:clinicId/slots')
  slots(@Param('clinicId', uuid) clinicId: string, @Query('examId', uuid) examId: string, @Query('date') date: string) {
    return this.svc.getSlots(clinicId, examId, date);
  }

  /** Book for oneself (the patient record is created / linked to the center). */
  @Post('centers/:clinicId/book')
  @ActingPatientAware('BOOK')
  async book(
    @Param('clinicId', uuid) clinicId: string,
    @Body() dto: BookExamDto,
    @Req() req: any,
    @ActingPatientId() actingPatientId?: string,
  ) {
    // patientId comes from the logged-in user (or the family member they act
    // for) only; a referral (orderId) must be theirs.
    const patientId = await this.svc.patientIdForUser(req.user.sub, clinicId, actingPatientId);
    const order = await this.svc.book(clinicId, { ...dto, patientId: undefined, priority: undefined, externalReferringDoctorName: undefined }, {
      userId: req.user.sub,
      patientId,
      online: true,
    });
    return { orderId: order.id, accessionNumber: order.accessionNumber, scheduledFor: order.scheduledFor };
  }

  @Get('my')
  @ActingPatientAware('VIEW')
  my(@Req() req: any, @ActingPatientId() actingPatientId?: string) {
    return actingPatientId ? this.svc.myExams(actingPatientId, true) : this.svc.myExams(req.user.sub);
  }

  @Post('my/:orderId/cancel')
  @ActingPatientAware('BOOK')
  cancel(@Param('orderId', uuid) orderId: string, @Req() req: any, @ActingPatientId() actingPatientId?: string) {
    return this.svc.cancelMyExam(req.user.sub, orderId, actingPatientId);
  }
}
