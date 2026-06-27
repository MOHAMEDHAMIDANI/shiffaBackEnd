import { PartialType } from '@nestjs/swagger';
import { CreateRecurringPatternDto } from './create-recurring_pattern.dto';

export class UpdateRecurringPatternDto extends PartialType(
  CreateRecurringPatternDto,
) {}
