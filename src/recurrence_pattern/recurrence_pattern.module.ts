import { Module } from '@nestjs/common';
import { RecurrencePatternController } from './recurrence_pattern.controller';
import { RecurrencePatternService } from './recurrence_pattern.service';

@Module({
  controllers: [RecurrencePatternController],
  providers: [RecurrencePatternService]
})
export class RecurrencePatternModule {}
