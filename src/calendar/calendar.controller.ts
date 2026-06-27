import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { CalendarService } from './calendar.service';
import { CreateClinicEventDto } from './dto/create-clinic-event.dto';
import { UpdateClinicEventDto } from './dto/update-clinic-event.dto';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';

@Controller('calendar')
@UseGuards(AuthGuard, RolesGuard)
export class CalendarController {
  constructor(private readonly calendarService: CalendarService) {}

  @Get('events')
  async findAll(
    @Query('from') from: string,
    @Query('to') to: string,
    @Req() req: any,
  ) {
    const fromDate = new Date(from);
    const toDate = new Date(to);

    // Safety check
    if (isNaN(fromDate.getTime()) || isNaN(toDate.getTime())) {
      return { data: [] };
    }

    const userId = req.user.sub;
    const events = await this.calendarService.findAll(userId, fromDate, toDate);
    return { data: events };
  }

  @Post('events')
  async create(@Body() createDto: CreateClinicEventDto, @Req() req: any) {
    const userId = req.user.sub;
    const events = await this.calendarService.create(createDto, userId);
    // Return the first event representing the series
    return events[0];
  }

  @Patch('events/:id')
  async update(
    @Param('id') id: string,
    @Body() updateDto: UpdateClinicEventDto,
  ) {
    return this.calendarService.update(id, updateDto);
  }

  @Delete('events/:id')
  async remove(@Param('id') id: string, @Query('scope') scope?: string) {
    await this.calendarService.remove(id, scope);
    return { success: true };
  }
}
