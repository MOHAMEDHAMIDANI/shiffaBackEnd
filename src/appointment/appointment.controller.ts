import { DataSource } from 'typeorm';
import { resolveBookingMode } from 'src/clinic_branch/booking-mode';
import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
import { NoHospitalAppointmentsGuard } from './no-hospital-appointments.guard';
import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  ParseUUIDPipe,
  ParseIntPipe,
  HttpStatus,
  Logger,
  UseGuards,
  Req,
  Res,
  SetMetadata,
} from '@nestjs/common';
import { Scope } from 'src/common/scope/scope.decorator';
import { Request, Response } from 'express';
import { AppointmentService } from './appointment.service';
import { BookAppointmentDto } from './dto/book-appointment.dto';
import { GuestBookAppointmentDto } from './dto/guest-book-appointment.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { Public } from 'src/common/decorators/public.decorator';
import { role_type } from 'src/common/enum/all.enum';
import { Throttle } from '@nestjs/throttler';
import { CalenderService } from './calender.service';
import { AppointmentAvailabilityService } from './services/appointment-availability.service';
import { CreateRecurringPatternDto } from './dto/create-recurring_pattern.dto';
import { SKIP_SUBSCRIPTION_CHECK } from 'src/subscription/subscription.guard';
import { RequireFeature } from 'src/common/decorators/require-feature.decorator';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';
import { BookMergeService, parseBookMode } from './services/book-merge.service';

@Controller('appointment')
@AuthorizedInHandler('AppointmentService: isMyAppointment / own recurring series / facility of the appointment, others via @Scope')
export class AppointmentController {
  private readonly logger = new Logger(AppointmentController.name);

  constructor(
    private readonly appointmentService: AppointmentService,
    private readonly calendarService: CalenderService,
    private readonly appointmentAvailabilityService: AppointmentAvailabilityService,
    private readonly dataSource: DataSource,
    private readonly bookMerge: BookMergeService,
  ) {}

  // ==========================================
  // ONE BOOK PER BRANCH (shared ↔ per doctor)
  // ==========================================

  /** Upcoming bookings that are not in the book of `mode` (default: the branch's own), with doctor suggestions. */
  @Get('branch/:branchId/book')
  @UseGuards(AuthGuard)
  @Scope({ kind: 'clinic', key: 'branchId', level: 'manage' })
  bookPreview(@Param('branchId', new ParseUUIDPipe()) branchId: string, @Query('mode') mode?: string) {
    return this.bookMerge.preview(branchId, mode ? parseBookMode(mode) : undefined);
  }

  /** Switches the branch to `mode` (if needed) and moves those bookings into its book. */
  @Post('branch/:branchId/book')
  @UseGuards(AuthGuard)
  @Scope({ kind: 'clinic', key: 'branchId', level: 'manage' })
  bookApply(
    @Param('branchId', new ParseUUIDPipe()) branchId: string,
    @Body() body: { mode?: string; doctors?: Record<string, string | null> },
  ) {
    return this.bookMerge.apply(branchId, parseBookMode(body?.mode), body?.doctors ?? {});
  }

  // ==========================================
  // APPOINTMENT MANAGEMENT
  // ==========================================

  @Post('book-appointment')
  @UseGuards(AuthGuard)
  @UseGuards(NoHospitalAppointmentsGuard)
  @ActingPatientAware('BOOK')
  async userBookAppointment(
    @Body() bookAppointmentDto: BookAppointmentDto,
    @Req() req: Request,
    @Res() res: Response,
    @ActingPatientId() actingPatientId?: string,
  ) {
    return this.appointmentService.userBookAppointment(
      bookAppointmentDto,
      req,
      res,
      actingPatientId,
    );
  }

  /** Calendar "start consultation": links the patient record (and the doctor in a shared book). */
  @Post(':id/start-consultation')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, role_type.RECEPTIONIST, role_type.NURSE)
  async startConsultation(@Param('id') id: string, @Req() req: Request) {
    return this.appointmentService.startConsultationFromAppointment(id, (req as any).user);
  }

  @Get('my-appointments')
  @UseGuards(AuthGuard)
  @ActingPatientAware('VIEW')
  async getUserAppointments(
    @Query('page', new ParseIntPipe({ optional: true })) page: number = 1,
    @Query('limit', new ParseIntPipe({ optional: true })) limit: number = 20,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
    @Req() req?: Request,
    @Res() res?: Response,
    @ActingPatientId() actingPatientId?: string,
  ) {
    return this.appointmentService.getUserAppointments(
      page,
      limit,
      status,
      branchId,
      req,
      res,
      actingPatientId,
    );
  }

  @Get('upcoming')
  @UseGuards(AuthGuard)
  @ActingPatientAware('VIEW')
  async getUpcomingAppointments(
    @Query('limit', new ParseIntPipe({ optional: true })) limit: number = 10,
    @Req() req?: Request,
    @Res() res?: Response,
    @ActingPatientId() actingPatientId?: string,
  ) {
    return this.appointmentService.getUpcomingAppointments(limit, req, res, actingPatientId);
  }

  @Get(':id')
  @UseGuards(AuthGuard)
  async getAppointmentById(
    @Param('id') id: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.getAppointmentById(id, req, res);
  }

  @Patch('reschedule/:id')
  @UseGuards(AuthGuard)
  async rescheduleAppointment(
    @Param('id') id: string,
    @Body() body: { newSlotId: string; reason?: string },
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.rescheduleAppointment(
      id,
      body.newSlotId,
      body.reason,
      req,
      res,
    );
  }
  @Patch('confirm/:id')
  @UseGuards(AuthGuard)
  async confirmAppointment(
    @Param('id') id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    return this.appointmentService.confirmAppointment(id, req, res);
  }

  @Patch('cancel-appointment/:id')
  @UseGuards(AuthGuard)
  async userCancelAppointment(
    @Param('id') id: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.userCancelAppointment(id, req, res);
  }

  // Public endpoint — no AuthGuard. Rate-limit via @Throttle once ThrottlerModule is added.
  @Post('guest-book')
  @Public()
  @UseGuards(NoHospitalAppointmentsGuard)
  // @Throttle({ default: { limit: 5, ttl: 60000 } })
  async guestBookAppointment(
    @Body() dto: GuestBookAppointmentDto,
    @Res() res: Response,
  ) {
    return this.appointmentService.guestBookAppointment(dto, res);
  }

  // Doctor / Clinic only — role enforcement in service layer
  @Scope({ kind: 'appointment' })
  @Patch('no-show/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
  async markNoShow(
    @Param('id') id: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.markNoShow(id, req, res);
  }

  @Scope({ kind: 'appointment' })
  @Patch('complete/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
  async markComplete(
    @Param('id') id: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.markComplete(id, req, res);
  }

  @Scope({ kind: 'appointment' })
  @Patch('doctor-cancel/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
  async doctorCancelAppointment(
    @Param('id') id: string,
    @Body() body: { reason?: string },
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.doctorCancelAppointment(
      id,
      body.reason,
      req,
      res,
    );
  }

  @Scope({ kind: 'appointment' })
  @Patch('doctor-reschedule/:id')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
  async doctorRescheduleAppointment(
    @Param('id') id: string,
    @Body() body: { newSlotId: string; reason?: string },
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.doctorRescheduleAppointment(
      id,
      body.newSlotId,
      body.reason,
      req,
      res,
    );
  }

  // ==========================================
  // RECURRING APPOINTMENTS
  // ==========================================

  @Post('recurring')
  @UseGuards(AuthGuard)
  @UseGuards(NoHospitalAppointmentsGuard)
  async createRecurringAppointment(
    @Body() createRecurringPatternDto: CreateRecurringPatternDto,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.bookRecurringAppointment(
      createRecurringPatternDto,
      req,
      res,
    );
  }

  @Get('recurring/my-recurring')
  @UseGuards(AuthGuard)
  async getUserRecurringAppointments(
    @Query('page', new ParseIntPipe({ optional: true })) page: number = 1,
    @Query('limit', new ParseIntPipe({ optional: true })) limit: number = 20,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.getUserRecurringAppointments(
      page,
      limit,
      req,
      res,
    );
  }

  @Get('recurring/:id')
  @UseGuards(AuthGuard)
  async getRecurringAppointmentById(
    @Param('id') id: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.getRecurringAppointmentById(id, req, res);
  }

  /** Staff / patient: stop a series from a date (cancels its appointments on or after it). */
  @Patch('recurring/:id/stop')
  @UseGuards(AuthGuard)
  async stopSeries(@Param('id') id: string, @Body() body: { fromDate?: string }, @Req() req: Request) {
    return this.appointmentService.stopSeries(id, (req as any).user, body?.fromDate);
  }

  @Patch('recurring/cancel/:id')
  @UseGuards(AuthGuard)
  async cancelRecurringAppointment(
    @Param('id') id: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.cancelRecurringAppointment(id, req, res);
  }

  @Patch('recurring/resume/:id')
  @UseGuards(AuthGuard)
  async resumeRecurringAppointment(
    @Param('id') id: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.resumeRecurringAppointment(id, req, res);
  }

  // ==========================================
  // DOCTOR & CLINIC ENDPOINTS
  // ==========================================

  @Scope({ kind: 'doctor', in: 'body', key: 'doctorId', level: 'access', optional: true }, { kind: 'clinic', in: 'body', key: 'clinicId', optional: true }, { kind: 'clinic', in: 'body', key: 'branchId', optional: true })
  @Post('schedule-reset')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
  async resetSchedule(
    @Body() body: { doctorId: string; clinicId: string; branchId: string },
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.resetSchedule(
      body.doctorId,
      body.clinicId,
      body.branchId,
      req,
      res,
    );
  }

  @Scope({ kind: 'doctor', in: 'query', key: 'doctorId', level: 'access', optional: true }, { kind: 'clinic', in: 'query', key: 'branchId', optional: true })
  @Get('schedule-reset/status')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
  async getScheduleResetStatus(
    @Query('doctorId') doctorId: string,
    @Query('branchId') branchId: string,
    @Res() res?: Response,
  ) {
    return this.appointmentService.getScheduleResetStatus(
      doctorId,
      branchId,
      res,
    );
  }

  @Scope({ kind: 'doctor', key: 'doctorId', level: 'access' }, { kind: 'clinic', in: 'query', key: 'clinicId', optional: true }, { kind: 'clinic', in: 'query', key: 'branchId', optional: true })
  @Get('doctor/:doctorId/appointments')
  @UseGuards(AuthGuard)
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  async getDoctorAppointments(
    @Param('doctorId') doctorId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('page', new ParseIntPipe({ optional: true })) page: number = 1,
    @Query('limit', new ParseIntPipe({ optional: true })) limit: number = 50,
    @Query('status') status?: string,
    @Query('clinicId') clinicId?: string,
    @Query('branchId') branchId?: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.getDoctorAppointments(
      doctorId,
      startDate,
      endDate,
      page,
      limit,
      status,
      clinicId,
      branchId,
      res,
    );
  }

  @Scope({ kind: 'clinic' })
  @Get('clinic/:clinicId/appointments')
  @UseGuards(AuthGuard)
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  async getClinicAppointments(
    @Param('clinicId') clinicId: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('userId') userId?: string,
    @Query('page', new ParseIntPipe({ optional: true })) page: number = 1,
    @Query('limit', new ParseIntPipe({ optional: true })) limit: number = 50,
    @Query('status') status?: string,
    @Query('branchId') branchId?: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.getClinicAppointments(
      clinicId,
      startDate,
      endDate,
      page,
      limit,
      status,
      res,
      userId,
      branchId || undefined,
    );
  }

  @Scope({ kind: 'doctor', key: 'doctorId', level: 'access' })
  @Get('stats/doctor/:doctorId')
  @UseGuards(AuthGuard)
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  async getDoctorStats(
    @Param('doctorId') doctorId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.getDoctorStats(
      doctorId,
      new Date(startDate),
      new Date(endDate),
      res,
    );
  }

  // ==========================================
  // AVAILABILITY & SLOTS
  // ==========================================

  @Scope({ kind: 'clinic', in: 'query', key: 'clinicId', optional: true }, { kind: 'clinic', in: 'query', key: 'branchId', optional: true }, { kind: 'doctor', in: 'query', key: 'doctorId', level: 'access', optional: true })
  // Read-only agenda view, kept open all day by staff (several tabs, live refresh)
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @Get('calendar/month')
  @UseGuards(AuthGuard)
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  async getCalendarMonth(
    @Query('clinicId') clinicId: string,
    @Query('branchId') branchId: string,
    @Query('doctorId') doctorId: string,
    @Query('year', new ParseIntPipe({ optional: false })) year: number,
    @Query('month', new ParseIntPipe({ optional: false })) month: number,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.calendarService.getMonthView(
      clinicId,
      branchId,
      doctorId,
      year,
      month,
      res,
    );
  }

  @Scope({ kind: 'clinic', in: 'query', key: 'clinicId', optional: true }, { kind: 'clinic', in: 'query', key: 'branchId', optional: true }, { kind: 'doctor', in: 'query', key: 'doctorId', level: 'access', optional: true })
  // Read-only agenda view, kept open all day by staff (several tabs, live refresh)
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @Get('calendar/week')
  @UseGuards(AuthGuard)
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  async getCalendarWeek(
    @Query('clinicId') clinicId: string,
    @Query('branchId') branchId: string,
    @Query('doctorId') doctorId: string,
    @Query('startDate') startDate: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.calendarService.getWeekView(
      clinicId,
      branchId,
      doctorId,
      new Date(startDate),
      res,
    );
  }

  @Scope({ kind: 'clinic', in: 'query', key: 'clinicId', optional: true }, { kind: 'clinic', in: 'query', key: 'branchId', optional: true }, { kind: 'doctor', in: 'query', key: 'doctorId', level: 'access', optional: true })
  // Read-only agenda view, kept open all day by staff (several tabs, live refresh)
  @Throttle({ default: { limit: 300, ttl: 60000 } })
  @Get('calendar/day')
  @UseGuards(AuthGuard)
  @SetMetadata(SKIP_SUBSCRIPTION_CHECK, true)
  async getCalendarDay(
    @Query('clinicId') clinicId: string,
    @Query('branchId') branchId: string,
    @Query('doctorId') doctorId: string,
    @Query('date') date: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.calendarService.getDayView(
      clinicId,
      branchId,
      doctorId,
      new Date(date),
      res,
    );
  }

  /** How a patient may come to this branch / doctor: APPOINTMENTS, QUEUE or BOTH (booking screens). */
  @Get('booking-mode')
  @Public()
  async bookingMode(@Query('branchId') branchId?: string, @Query('doctorId') doctorId?: string) {
    const uuid = /^[0-9a-f-]{36}$/i;
    if (!branchId || !uuid.test(branchId) || (doctorId && !uuid.test(doctorId))) return { mode: 'BOTH' };
    return { mode: await resolveBookingMode(this.dataSource, branchId, doctorId || null) };
  }

  @Get('slots/available')
  @Public()
  async getAvailableSlots(
    @Query('clinicId') clinicId: string,
    @Query('branchId') branchId: string,
    @Query('doctorId') doctorId: string,
    @Query('date') date: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    return this.appointmentService.getAvailableSlots(
      clinicId,
      branchId,
      doctorId,
      date,
      res,
    );
  }

  @Get('slots/availability-summary')
  @Public()
  async getAvailabilitySummary(
    @Query('clinicId') clinicId: string,
    @Query('branchId') branchId: string,
    @Query('doctorId') doctorId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Req() req?: Request,
    @Res() res?: Response,
  ) {
    if (!clinicId || !branchId || !doctorId || !startDate || !endDate) {
      return res?.status(HttpStatus.BAD_REQUEST).send({
        message:
          'clinicId, branchId, doctorId, startDate, and endDate are required',
      });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return res?.status(HttpStatus.BAD_REQUEST).send({
        message: 'Invalid startDate or endDate format',
      });
    }

    const diffTime = Math.abs(end.getTime() - start.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    if (diffDays > 180) {
      return res?.status(HttpStatus.BAD_REQUEST).send({
        message: 'Date range cannot exceed 180 days',
      });
    }

    return this.appointmentService.getAvailabilitySummary(
      clinicId,
      branchId,
      doctorId,
      start,
      end,
      res,
    );
  }
  @Scope({ kind: 'appointment_slot' })
  @Patch('slots/:id/toggle-block')
  @UseGuards(AuthGuard, RolesGuard)
  // @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
  @RequireFeature('appointments')
  async toggleSlotBlock(
    @Param('id') id: string,
    @Body() body: { isBlocked: boolean; reason?: string },
    @Res() res: Response,
  ) {
    const success = await this.appointmentService.toggleSlotBlock(
      id,
      body.isBlocked,
      body.reason,
    );
    if (success) {
      return res.status(HttpStatus.OK).send({ message: 'Slot status updated' });
    }
    return res
      .status(HttpStatus.BAD_REQUEST)
      .send({ message: 'Failed to update slot status' });
  }

  @Scope({ kind: 'appointment' })
  @Patch(':id/notes')
  @UseGuards(AuthGuard, RolesGuard)
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
  async updateNotes(
    @Param('id') id: string,
    @Body() body: { notes: string },
    @Res() res: Response,
  ) {
    const success = await this.appointmentService.addNoteToAppointment(
      id,
      body.notes,
    );
    if (success) {
      return res
        .status(HttpStatus.OK)
        .send({ message: 'Notes updated successfully' });
    }
    return res
      .status(HttpStatus.BAD_REQUEST)
      .send({ message: 'Failed to update notes' });
  }
}
// @Patch('slots/:id/toggle-block')
// @UseGuards(AuthGuard, RolesGuard)
// @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN)
// async toggleSlotBlock(
//   @Param('id') id: string,
//   @Body() body: { isBlocked: boolean; reason?: string },
//   @Res() res: Response,
// ) {
//   const success = await this.appointmentService.toggleSlotBlock(
//     id,
//     body.isBlocked,
//     body.reason,
//   );
//   if (success) {
//     return res.status(HttpStatus.OK).send({ message: 'Slot status updated' });
//   }
//   return res
