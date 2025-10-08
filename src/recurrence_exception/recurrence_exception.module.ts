import { Module } from '@nestjs/common';
import { RecurrenceExceptionController } from './recurrence_exception.controller';
import { RecurrenceExceptionService } from './recurrence_exception.service';

@Module({
  controllers: [RecurrenceExceptionController],
  providers: [RecurrenceExceptionService]
})
export class RecurrenceExceptionModule {}
