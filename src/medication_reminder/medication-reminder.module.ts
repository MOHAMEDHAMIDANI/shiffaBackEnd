import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MedicationReminderEntity } from './entity/medication-reminder.entity';
import { MedicationLogEntity } from './entity/medication-log.entity';
import { MedicationReminderService } from './medication-reminder.service';
import { MedicationReminderController } from './medication-reminder.controller';

import { NotificationModule } from 'src/notification/notification.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      MedicationReminderEntity,
      MedicationLogEntity,
    ]),
    NotificationModule,
  ],
  controllers: [MedicationReminderController],
  providers: [MedicationReminderService],
  exports: [MedicationReminderService],
})
export class MedicationReminderModule {}
