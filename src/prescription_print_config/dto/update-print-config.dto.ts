import { PartialType } from '@nestjs/mapped-types';
import { CreatePrescriptionPrintConfigDto } from './create-print-config.dto';

export class UpdatePrescriptionPrintConfigDto extends PartialType(
  CreatePrescriptionPrintConfigDto,
) {}
