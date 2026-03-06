import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { DoctorAvailabilityService } from './doctor_availability.service';
import { QueryDoctorAvailabilityDto } from './dto/query-doctor_availability.dto';
import { CreateDoctorAvailabilityDto } from './dto/create-doctor_availability.dto';
import { UpdateDoctorAvailabilityDto } from './dto/update-doctor_availability.dto';

@Controller('doctor-availability')
@UseGuards(AuthGuard)
export class DoctorAvailabilityController {
  constructor(
    private readonly doctorAvailabilityService: DoctorAvailabilityService,
  ) {}

  @Post()
  create(@Body() dto: CreateDoctorAvailabilityDto) {
    return this.doctorAvailabilityService.create(dto);
  }

  @Get()
  findAll() {
    return this.doctorAvailabilityService.findAll();
  }

  @Get(':id')
  findOne(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.doctorAvailabilityService.findOne(id);
  }

  @Patch(':id')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateDoctorAvailabilityDto,
  ) {
    return this.doctorAvailabilityService.update(id, dto);
  }

  @Delete(':id')
  remove(@Param('id', new ParseUUIDPipe()) id: string) {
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
