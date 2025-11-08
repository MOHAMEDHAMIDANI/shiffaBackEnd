import { Controller } from '@nestjs/common';
import { AppointmentRepository } from './appointment.repository';
import { AppointmentService } from './appointment.service';

@Controller('appointment')
export class AppointmentController {
    constructor(private readonly appointmentService : AppointmentService){

    }
}
