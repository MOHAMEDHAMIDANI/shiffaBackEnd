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
  ForbiddenException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CalendarService } from './calendar.service';
import { CreateClinicEventDto } from './dto/create-clinic-event.dto';
import { UpdateClinicEventDto } from './dto/update-clinic-event.dto';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@Controller('calendar')
@UseGuards(AuthGuard, RolesGuard)
@AuthorizedInHandler('own events only: findAll / create by req.user.sub, assertOwnEvent for changes')
export class CalendarController {
  constructor(
    private readonly calendarService: CalendarService,
    private readonly dataSource: DataSource,
  ) {}

  /** Calendar events are personal: only their owner / creator may change them. */
  private async assertOwnEvent(id: string, userId: string) {
    if (!/^[0-9a-f-]{36}$/i.test(String(id ?? ''))) throw new ForbiddenException('Not your event');
    const rows = await this.dataSource.query(
      `SELECT 1 FROM clinic_events WHERE id = $1 AND (user_id = $2 OR created_by = $2) LIMIT 1`,
      [id, userId],
    );
    if (!rows.length) throw new ForbiddenException('Not your event');
  }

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
    @Req() req: any,
  ) {
    await this.assertOwnEvent(id, req.user.sub);
    return this.calendarService.update(id, updateDto);
  }

  @Delete('events/:id')
  async remove(
    @Param('id') id: string,
    @Req() req: any,
    @Query('scope') scope?: string,
  ) {
    await this.assertOwnEvent(id, req.user.sub);
    await this.calendarService.remove(id, scope);
    return { success: true };
  }
}
