import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import { ClinicEvent } from './entities/clinic-event.entity';
import { ClinicEventReminder } from './entities/clinic-event-reminder.entity';
import { CreateClinicEventDto } from './dto/create-clinic-event.dto';
import { UpdateClinicEventDto } from './dto/update-clinic-event.dto';
import { UserEntity } from '../user/entity/user.entity';
import { ClinicEntity } from '../clinic/entity/clinic.entity';
import { ClinicStaffEntity } from '../clinic_staff/entity/clinic_staff.entity';
import { v4 as uuidv4 } from 'uuid';
import { InjectPgBoss } from '../common/pg-boss/pg-boss.module';
import { PgBoss } from 'pg-boss';

@Injectable()
export class CalendarService {
  constructor(
    @InjectRepository(ClinicEvent)
    private eventRepo: Repository<ClinicEvent>,
    @InjectPgBoss() private readonly boss: PgBoss,
  ) {}

  async findAll(userId: string, from: Date, to: Date): Promise<ClinicEvent[]> {
    return this.eventRepo.find({
      where: {
        user: { id: userId },
        startAt: LessThanOrEqual(to),
        endAt: MoreThanOrEqual(from),
      },
      relations: ['reminders', 'createdBy'],
      order: { startAt: 'ASC' },
    });
  }

  async create(createDto: CreateClinicEventDto, userId: string): Promise<ClinicEvent[]> {
    const events: ClinicEvent[] = [];
    const repeatGroupId = createDto.repeatRule !== 'none' ? uuidv4() : null;
    
    // Determine how many events to generate based on repeatRule
    let count = 1;
    if (createDto.repeatRule === 'daily') count = 365;
    else if (createDto.repeatRule === 'weekly') count = 52;
    else if (createDto.repeatRule === 'monthly') count = 12;

    const baseStart = new Date(createDto.startAt);
    const baseEnd = new Date(createDto.endAt);

    for (let i = 0; i < count; i++) {
      const event = this.eventRepo.create({
        ...createDto,
        user: { id: userId } as UserEntity,
        createdBy: { user: { id: userId } } as any, // In a real scenario, find staff by userId
        repeatGroupId,
        reminders: createDto.reminders?.map((r) => {
          const rem = new ClinicEventReminder();
          rem.offsetMin = r.offsetMin;
          rem.method = r.method;
          return rem;
        }),
      });

      // Calculate start and end for this occurrence
      const currentStart = new Date(baseStart);
      const currentEnd = new Date(baseEnd);

      if (createDto.repeatRule === 'daily') {
        currentStart.setDate(currentStart.getDate() + i);
        currentEnd.setDate(currentEnd.getDate() + i);
      } else if (createDto.repeatRule === 'weekly') {
        currentStart.setDate(currentStart.getDate() + i * 7);
        currentEnd.setDate(currentEnd.getDate() + i * 7);
      } else if (createDto.repeatRule === 'monthly') {
        currentStart.setMonth(currentStart.getMonth() + i);
        currentEnd.setMonth(currentEnd.getMonth() + i);
      }

      event.startAt = currentStart;
      event.endAt = currentEnd;
      // Only the first event keeps the 'rule' for UI purposes
      event.repeatRule = i === 0 ? createDto.repeatRule : 'none';

      events.push(event);
    }

    const savedEvents = await this.eventRepo.save(events);
    
    // Schedule reminder jobs for the new events
    for (const savedEvent of savedEvents) {
      if (!savedEvent.reminders || savedEvent.reminders.length === 0) continue;
      for (const reminder of savedEvent.reminders) {
        await this.scheduleReminderJob(savedEvent, reminder);
      }
    }

    return savedEvents;
  }

  async update(id: string, updateDto: UpdateClinicEventDto): Promise<ClinicEvent> {
    const event = await this.eventRepo.findOne({
      where: { id },
      relations: ['reminders'],
    });

    if (!event) throw new NotFoundException('Event not found');

    const { scope, reminders, ...rest } = updateDto;

    // Standard update for single event (or if scope=single)
    if (!scope || scope === 'single' || !event.repeatGroupId) {
      Object.assign(event, rest);
      if (reminders) {
        // Simple strategy: replace all reminders
        event.reminders = reminders.map((r) => {
          const rem = new ClinicEventReminder();
          rem.offsetMin = r.offsetMin;
          rem.method = r.method;
          return rem;
        });
      }
      const savedEvent = await this.eventRepo.save(event);
      
      // Schedule reminder jobs for the updated event
      if (savedEvent.reminders && savedEvent.reminders.length > 0) {
        for (const reminder of savedEvent.reminders) {
          await this.scheduleReminderJob(savedEvent, reminder);
        }
      }
      
      return savedEvent;
    }

    // Future handling for 'future' or 'all' scope would go here
    // e.g., finding all events with same repeatGroupId and updating them.
    // For simplicity of this implementation, we handle single updates.
    throw new Error('Batch updates not fully implemented yet');
  }

  async remove(id: string, scope?: string): Promise<void> {
    const event = await this.eventRepo.findOne({ where: { id } });
    if (!event) throw new NotFoundException('Event not found');

    if (!scope || scope === 'single' || !event.repeatGroupId) {
      await this.eventRepo.delete(id);
      return;
    }

    if (scope === 'all') {
      await this.eventRepo.delete({ repeatGroupId: event.repeatGroupId });
    } else if (scope === 'future') {
      await this.eventRepo.delete({
        repeatGroupId: event.repeatGroupId,
        startAt: MoreThanOrEqual(event.startAt),
      });
    }
  }

  private async scheduleReminderJob(event: ClinicEvent, reminder: ClinicEventReminder) {
    const fireTimeMs = event.startAt.getTime() - reminder.offsetMin * 60_000;
    
    // Past fire times: skip scheduling if the fire time has already passed
    if (fireTimeMs <= Date.now()) {
      return;
    }

    // Job deduplication / rescheduling using singletonKey
    await this.boss.send(
      'calendar-reminder',
      { reminderId: reminder.id, scheduledFireTime: fireTimeMs },
      {
        startAfter: new Date(fireTimeMs),
        singletonKey: `calendar-reminder:${reminder.id}`
      }
    );
  }
}
