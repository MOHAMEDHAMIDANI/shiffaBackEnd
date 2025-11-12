import { Body, Controller, Post, Req, Res, UseGuards } from '@nestjs/common';
import { AppointmentService } from './appointment.service';
import { BookAppointmentDto } from './dto/book-appointment.dto';
import { Request, Response } from 'express';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('appointment')
export class AppointmentController {
    constructor(private readonly appointmentService: AppointmentService) {
    }
    @Post('/book-appointment')
    @UseGuards(AuthGuard)
    async userBookAppointment(@Body() bookAppointmentDto: BookAppointmentDto , @Req() req: Request , @Res() res: Response) {
        {
            return this.appointmentService.userBookAppointment(bookAppointmentDto, req, res);
        }
    }
}
