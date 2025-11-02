import { PartialType } from '@nestjs/swagger';
import { CreateClinicMedicationStockDto } from './create-clinic_medication_stock.dto';

export class UpdateClinicMedicationStockDto extends PartialType(
  CreateClinicMedicationStockDto,
) {}
