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
  create(@Req() req: any, @Body() dto: CreateMedicationReminderDto) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.create(userId, dto);
  }

  @Get('today')
  getTodayDoses(@Req() req: any, @Query('date') date?: string) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.getTodayDoses(userId, date);
  }

  @Get('stats')
  getStats(@Req() req: any, @Query('days') days?: string) {
    const userId = req.user.sub || req.user.id;
    const parsedDays = days ? parseInt(days, 10) : 7;
    return this.reminderService.getAdherenceStats(userId, parsedDays);
  }

  @Get()
  findAll(@Req() req: any) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.findAll(userId);
  }

  @Get(':id')
  findOne(@Req() req: any, @Param('id') id: string) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.findOne(userId, id);
  }

  @Patch(':id')
  update(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: UpdateMedicationReminderDto,
  ) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.update(userId, id, dto);
  }

  @Delete(':id')
  remove(@Req() req: any, @Param('id') id: string) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.remove(userId, id);
  }

  @Post('dose/log')
  logDose(@Req() req: any, @Body() dto: LogDoseDto) {
    const userId = req.user.sub || req.user.id;
    return this.reminderService.logDose(userId, dto);
  }
}
