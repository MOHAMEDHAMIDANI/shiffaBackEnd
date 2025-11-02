import { PartialType } from '@nestjs/swagger';
import { CreateClinicStockDto } from './create-clinic_stock.dto';

export class UpdateClinicStockDto extends PartialType(CreateClinicStockDto) {}
