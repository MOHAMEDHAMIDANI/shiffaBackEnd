import { PartialType } from '@nestjs/swagger';
import { CreatePrescriptionHistoryDto } from './create-prescription_history.dto';

export class UpdatePrescriptionHistoryDto extends PartialType(
  CreatePrescriptionHistoryDto,
) {}
