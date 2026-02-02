import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthGuard } from 'src/auth/auth.guard';

// Services
import { AppointmentService } from './appointment.service';
import { CalenderService } from './calender.service';

// DTOs
import { BookAppointmentDto } from './dto/book-appointment.dto';
import { CreateRecurringAppointmentDto } from './dto/create-recurring_appointment.dto';
import { UpdateRecurringAppointmentDto } from './dto/update-recurring_appointment.dto';
import { CreateRecurringPatternDto } from './dto/create-recurring_pattern.dto';
import { UpdateRecurringPatternDto } from './dto/update-recurring_pattern.dto';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles, ROLES_KEY } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';

@Controller('appointment')
//TODO: Add ensure days have slots to other end points where necessary (week, month , slots etc ...)
export class AppointmentController {
    constructor(
        private readonly appointmentService: AppointmentService,
        private readonly calendarService: CalenderService
    ) { }

    // ==========================================
    // CALENDAR VIEW ENDPOINTS
    // ==========================================

    /**
     * Get month view calendar with appointments
     */
    @Get('calendar/month')
    @UseGuards(AuthGuard)
    async getMonthView(
        @Query('clinicId') clinicId: string,
        @Query('doctorId') doctorId: string,
        @Query('year', ParseIntPipe) year: number,
        @Query('month', ParseIntPipe) month: number,
        @Res() res: Response,
    ) {
        return this.calendarService.getMonthView(clinicId, doctorId, year, month, res);
    }

    /**
     * Get week view calendar with appointments
     */
    @Get('calendar/week')
    @UseGuards(AuthGuard)
    async getWeekView(
        @Query('clinicId') clinicId: string,
        @Query('doctorId') doctorId: string,
        @Query('startDate') startDate: string,
        @Res() res: Response,
    ) {
        console.log('Received startDate:', startDate);
        return this.calendarService.getWeekView(clinicId, doctorId, new Date(startDate), res);
    }

    /**
     * Get day view calendar with appointments
     */
    @Get('calendar/day')
    @UseGuards(AuthGuard)
    async getDayView(
        @Query('clinicId') clinicId: string,
        @Query('doctorId') doctorId: string,
        @Query('date') date: string,
        @Res() res: Response,
    ) {
        return this.calendarService.getDayView(clinicId, doctorId, new Date(date), res);
    }

    /**
     * Get availability grid for date range
     */
    @Get('calendar/availability-grid')
    @UseGuards(AuthGuard)
    async getAvailabilityGrid(
        @Query('clinicId') clinicId: string,
        @Query('doctorId') doctorId: string,
        @Query('startDate') startDate: string,
        @Query('endDate') endDate: string,
        @Res() res: Response,
    ) {
        return this.calendarService.getAvailabilityGrid(
            clinicId,
            doctorId,
            new Date(startDate),
            new Date(endDate),
            res,
        );
    }

    // ==========================================
    // APPOINTMENT MANAGEMENT ENDPOINTS
    // ==========================================

    /**
     * Book a new appointment
     */
    @Post('/book-appointment')
    @UseGuards(AuthGuard)
    async userBookAppointment(
        @Body() bookAppointmentDto: BookAppointmentDto,
        @Req() req: Request,
        @Res() res: Response
    ) {
        return this.appointmentService.userBookAppointment(bookAppointmentDto, req, res);
    }

    /**
     * Get user's appointments with pagination
     */
    @Get('my-appointments')
    @UseGuards(AuthGuard, RolesGuard)
    @Roles(role_type.PATIENT)
    async getUserAppointments(
        @Query('page', ParseIntPipe) page: number = 1,
        @Query('limit', ParseIntPipe) limit: number = 20,
        @Req() req: Request,
        @Res() res: Response,
        @Query('status') status?: string,
    ) {
        return this.appointmentService.getUserAppointments(page, limit, status, req, res);
    }

    /**
     * Get user's upcoming appointments
     */
    @Get('upcoming')
    @UseGuards(AuthGuard)
    async getUpcomingAppointments(
        @Query('limit', ParseIntPipe) limit: number = 10,
        @Req() req: Request,
        @Res() res: Response,
    ) {
        return this.appointmentService.getUpcomingAppointments(limit, req, res);
    }

    /**
     * Get specific appointment by ID
     */
    @Get(':id')
    @UseGuards(AuthGuard)
    async getAppointmentById(
        @Param('id') id: string,
        @Req() req: Request,
        @Res() res: Response,
    ) {
        return this.appointmentService.getAppointmentById(id, req, res);
    }

    /**
     * Reschedule an existing appointment
     */
    @Patch('reschedule/:id')
    @UseGuards(AuthGuard)
    async rescheduleAppointment(
        @Param('id') id: string,
        @Body() body: { newSlotId: string; reason?: string },
        @Req() req: Request,
        @Res() res: Response,
    ) {
        return this.appointmentService.rescheduleAppointment(id, body.newSlotId, body.reason, req, res);
    }

    /**
     * Cancel an appointment
     */
    @Patch('/cancel-appointment/:id')
    @UseGuards(AuthGuard)
    async userCancelAppointment(
        @Param('id') id: string,
        @Req() req: Request,
        @Res() res: Response
    ) {
        return this.appointmentService.userCancelAppointment(id, req, res);
    }

    // ==========================================
    // RECURRING APPOINTMENT ENDPOINTS
    // ==========================================

    /**
     * Create a new recurring appointment series
     */
    @Post('recurring')
    @UseGuards(AuthGuard)
    @Roles(role_type.DOCTOR)
    async createRecurringAppointment(
        @Body() createRecurringPatternDto: CreateRecurringPatternDto,
        @Req() req: Request,
        @Res() res: Response
    ) {
        return this.appointmentService.bookRecurringAppointment(createRecurringPatternDto, req, res);
    }

    /**
     * Get user's recurring appointments
     */
    @Get('recurring/my-recurring')
    @UseGuards(AuthGuard)
    async getUserRecurringAppointments(
        @Query('page', ParseIntPipe) page: number = 1,
        @Query('limit', ParseIntPipe) limit: number = 20,
        @Req() req: Request,
        @Res() res: Response,
    ) {
        return this.appointmentService.getUserRecurringAppointments(page, limit, req, res);
    }

    /**
     * Get specific recurring appointment by ID
     */
    @Get('recurring/:id')
    @UseGuards(AuthGuard)
    async getRecurringAppointmentById(
        @Param('id') id: string,
        @Req() req: Request,
        @Res() res: Response,
    ) {
        return this.appointmentService.getRecurringAppointmentById(id, req, res);
    }

    /**
     * Cancel a recurring appointment series
     */
    @Patch('recurring/cancel/:id')
    @UseGuards(AuthGuard)
    async cancelRecurringAppointment(
        @Param('id') id: string,
        @Req() req: Request,
        @Res() res: Response,
    ) {
        return this.appointmentService.cancelRecurringAppointment(id, req, res);
    }

    /**
     * Resume a cancelled recurring appointment series
     */
    @Patch('recurring/resume/:id')
    @UseGuards(AuthGuard)
    async resumeRecurringAppointment(
        @Param('id') id: string,
        @Req() req: Request,
        @Res() res: Response,
    ) {
        return this.appointmentService.resumeRecurringAppointment(id, req, res);
    }

    // ==========================================
    // DOCTOR & CLINIC MANAGEMENT ENDPOINTS
    // ==========================================

    /**
     * Get appointments for a specific doctor
     */
    @Get('doctor/:doctorId/appointments')
    @UseGuards(AuthGuard)
    async getDoctorAppointments(
        @Param('doctorId') doctorId: string,
        @Query('page', ParseIntPipe) page: number = 1,
        @Query('limit', ParseIntPipe) limit: number = 50,
        @Res() res: Response,
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
    ) {
        return this.appointmentService.getDoctorAppointments(
            doctorId,
            startDate,
            endDate,
            page,
            limit,
            res,
        );
    }

    /**
     * Get appointments for a specific clinic
     */
    @Get('clinic/:clinicId/appointments')
    @UseGuards(AuthGuard)
    async getClinicAppointments(
        @Param('clinicId') clinicId: string,
        @Query('page', ParseIntPipe) page: number = 1,
        @Query('limit', ParseIntPipe) limit: number = 50,
        @Res() res: Response,
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
    ) {
        return this.appointmentService.getClinicAppointments(
            clinicId,
            startDate,
            endDate,
            page,
            limit,
            res,
        );
    }

    /**
     * Get statistics for a doctor
     */
    @Get('stats/doctor/:doctorId')
    @UseGuards(AuthGuard)
    async getDoctorStats(
        @Param('doctorId') doctorId: string,
        @Query('startDate') startDate: string,
        @Query('endDate') endDate: string,
        @Res() res: Response,
    ) {
        return this.appointmentService.getDoctorStats(
            doctorId,
            new Date(startDate),
            new Date(endDate),
            res,
        );
    }

    // ==========================================
    // AVAILABILITY & SLOTS ENDPOINTS
    // ==========================================

    /**
     * Get available slots for a specific date
     */
    @Get('slots/available')
    @UseGuards(AuthGuard)
    async getAvailableSlots(
        @Query('clinicId') clinicId: string,
        @Query('doctorId') doctorId: string,
        @Query('date') date: string,
        @Res() res: Response,
    ) {
        return this.appointmentService.getAvailableSlots(clinicId, doctorId, new Date(date), res);
    }

    /**
     * Get availability summary for a date range
     */
    @Get('slots/availability-summary')
    @UseGuards(AuthGuard)
    async getAvailabilitySummary(
        @Query('clinicId') clinicId: string,
        @Query('doctorId') doctorId: string,
        @Query('startDate') startDate: string,
        @Query('endDate') endDate: string,
        @Res() res: Response,
    ) {
        return this.appointmentService.getAvailabilitySummary(
            clinicId,
            doctorId,
            new Date(startDate),
            new Date(endDate),
            res,
        );
    }
}