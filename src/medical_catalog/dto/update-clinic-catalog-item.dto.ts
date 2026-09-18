import { PartialType } from '@nestjs/mapped-types';
import { CreateClinicCatalogItemDto } from './create-clinic-catalog-item.dto';

export class UpdateClinicCatalogItemDto extends PartialType(
  CreateClinicCatalogItemDto,
) {}
