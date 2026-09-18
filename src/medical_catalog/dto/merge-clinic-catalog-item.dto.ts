import { IsNotEmpty, IsUUID } from 'class-validator';

export class MergeClinicCatalogItemDto {
  @IsUUID()
  @IsNotEmpty()
  sourceId: string;

  @IsUUID()
  @IsNotEmpty()
  targetId: string;
}
