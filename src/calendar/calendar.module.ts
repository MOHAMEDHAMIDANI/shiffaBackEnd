import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CalendarService } from './calendar.service';
import { CalendarController } from './calendar.controller';
import { ClinicEvent } from './entities/clinic-event.entity';
import { ClinicEventReminder } from './entities/clinic-event-reminder.entity';

@Module({
  imports: [TypeOrmModule.forFeature([ClinicEvent, ClinicEventReminder])],
  controllers: [CalendarController],
  providers: [CalendarService],
  exports: [CalendarService],
})
export class CalendarModule {}
