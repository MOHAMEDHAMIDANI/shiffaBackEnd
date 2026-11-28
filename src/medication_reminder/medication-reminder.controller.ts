import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { MedicationReminderService } from './medication-reminder.service';
import { CreateMedicationReminderDto } from './dto/create-medication-reminder.dto';
import { UpdateMedicationReminderDto } from './dto/update-medication-reminder.dto';
import { LogDoseDto } from './dto/log-dose.dto';
import { AuthGuard } from '../auth/auth.guard';

@Controller('user/medication-reminders')
@UseGuards(AuthGuard)
export class MedicationReminderController {
  constructor(private readonly reminderService: MedicationReminderService) {}

  @Post()
  @ActingPatientAware('MANAGE')
  create(@Req() req: any, @Body() dto: CreateMedicationReminderDto, @ActingPatientId() actingPatientId?: string) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.create(userId, dto, actingPatientId);
  }

  @Get('today')
  @ActingPatientAware('VIEW')
  getTodayDoses(@Req() req: any, @Query('date') date?: string, @ActingPatientId() actingPatientId?: string) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.getTodayDoses(userId, date, actingPatientId);
  }

  @Get('stats')
  @ActingPatientAware('VIEW')
  getStats(@Req() req: any, @Query('days') days?: string, @ActingPatientId() actingPatientId?: string) {
    const userId = req.user.sub || req.user.id;
    const parsedDays = days ? parseInt(days, 10) : 7;
    return this.reminderService.getAdherenceStats(userId, parsedDays, actingPatientId);
  }

  @Get()
  @ActingPatientAware('VIEW')
  findAll(@Req() req: any, @ActingPatientId() actingPatientId?: string) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.findAll(userId, actingPatientId);
  }

  @Get(':id')
  @ActingPatientAware('VIEW')
  findOne(@Req() req: any, @Param('id') id: string, @ActingPatientId() actingPatientId?: string) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.findOne(userId, id, actingPatientId);
  }

  @Patch(':id')
  @ActingPatientAware('MANAGE')
  update(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: UpdateMedicationReminderDto,
    @ActingPatientId() actingPatientId?: string,
  ) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.update(userId, id, dto, actingPatientId);
  }

  @Delete(':id')
  @ActingPatientAware('MANAGE')
  remove(@Req() req: any, @Param('id') id: string, @ActingPatientId() actingPatientId?: string) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.remove(userId, id, actingPatientId);
  }

  @Post('dose/log')
  @ActingPatientAware('MANAGE')
  logDose(@Req() req: any, @Body() dto: LogDoseDto, @ActingPatientId() actingPatientId?: string) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.logDose(userId, dto, actingPatientId);
  }
}
